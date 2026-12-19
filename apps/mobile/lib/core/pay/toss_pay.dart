import 'dart:convert';
import 'dart:io';

import 'package:material_ui/material_ui.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../app/theme.dart';
import '../api/api.dart';
import '../config/app_config.dart';
import '../ui/widgets.dart';
import '../i18n/i18n.dart';

/// 결제 결과. ok면 서버 승인(/payments/confirm)까지 끝난 것.
class PayResult {
  const PayResult(this.ok, this.message);
  final bool ok;
  final String message;
}

/// 결제창(페이플 또는 토스페이먼츠 — 서버 /payments/prepare가 정한 결제사)을 앱 웹뷰에서 연다.
/// 페이플은 결제창이 인증 결과를 서버로 보내고 서버가 승인한 뒤 웹 주소 ?paid=주문&done=1로 돌려보낸다(웹뷰가 가로챈다).
/// 토스는 금액 · 주문번호는 서버가 정한 값(/payments/prepare)만 쓰고,
/// 결제창이 돌아오면 서버 승인(/payments/confirm)이 금액을 다시 확인한다(웹 pay-flow.js와 같은 흐름).
Future<PayResult?> startPayment(BuildContext context, String orderId) async {
  // 테스트 기간(정책 payment_test_mode): 결제창 없이 결제 완료로 처리한다
  final test = await Api.paymentTestStatus().catchError((_) => <String, dynamic>{});
  if (test['testMode'] == true) {
    await Api.testPay(orderId);
    return PayResult(true, tr('app.toss_pay.001'));
  }
  final prep = await Api.preparePayment(orderId);
  final p = (prep['payment'] as Map).cast<String, dynamic>();
  if (!context.mounted) return null;
  return Navigator.of(context).push<PayResult>(
    MaterialPageRoute(fullscreenDialog: true, builder: (_) => TossPayScreen(orderId: orderId, payment: p)),
  );
}

/// 결제 결과 주소(성공 · 실패) — 웹과 같은 모양을 쓰고 웹뷰가 가로챈다.
String payReturnUrl(String key, String orderId) => '${AppConfig.webOrigin}/?$key=${Uri.encodeComponent(orderId)}';

/// 돌아온 주소를 읽는다. 결제 결과 주소가 아니면 null.
({bool ok, bool done, String? paymentKey, String? providerOrderId, int? amount, String? code, String? message})? readPayReturn(Uri uri, String orderId) {
  if (!uri.toString().startsWith(AppConfig.webOrigin)) return null;
  final q = uri.queryParameters;
  if (q['paid'] == orderId) {
    return (ok: true, done: q['done'] == '1', paymentKey: q['paymentKey'], providerOrderId: q['orderId'], amount: int.tryParse(q['amount'] ?? ''), code: null, message: null);
  }
  if (q['payfail'] == orderId) {
    return (ok: false, done: false, paymentKey: null, providerOrderId: null, amount: null, code: q['code'], message: q['message']);
  }
  return null;
}

/// 페이플 결제창(앱카드 · 카카오페이 · 네이버페이). 결과 주소는 절대 주소(화면 전환) — 웹뷰에서도 팝업 없이 열린다.
String paypleHtml(Json p, String orderId) {
  final pp = (p['payple'] as Map).cast<String, dynamic>();
  final args = jsonEncode({
    'clientKey': p['clientKey'],
    'PCD_PAY_TYPE': 'card',
    'PCD_PAY_WORK': 'CERT',
    'PCD_CARD_VER': '02',
    'PCD_PAY_GOODS': pp['goods'],
    'PCD_PAY_TOTAL': p['amountKrw'],
    'PCD_PAY_OID': p['providerOrderId'],
    'PCD_RST_URL': pp['resultUrl'],
    'PCD_USER_DEFINE1': AppConfig.webOrigin,
  });
  final fail = jsonEncode(payReturnUrl('payfail', orderId));
  final src = const HtmlEscape().convert(pp['scriptUrl'] as String);
  return '''<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="$src"></script></head>
<body style="font-family:sans-serif;color:#191917;padding:24px"><p id="m">결제창을 여는 중이에요…</p>
<script>
try { PaypleCpayAuthCheck($args); }
catch (e) { location.href = $fail + "&message=" + encodeURIComponent(e.message || ""); }
</script></body></html>''';
}

String tossHtml(Json p, String orderId) {
  final args = jsonEncode({
    'clientKey': p['clientKey'],
    'amount': p['amountKrw'],
    'orderId': p['providerOrderId'],
    'orderName': p['orderName'],
    'successUrl': payReturnUrl('paid', orderId),
    'failUrl': payReturnUrl('payfail', orderId),
  });
  return '''<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="https://js.tosspayments.com/v2/standard"></script></head>
<body style="font-family:sans-serif;color:#191917;padding:24px"><p id="m">결제창을 여는 중이에요…</p>
<script>
const a = $args;
(async () => {
  try {
    const toss = TossPayments(a.clientKey);
    await toss.payment({ customerKey: TossPayments.ANONYMOUS }).requestPayment({
      method: "CARD", amount: { currency: "KRW", value: a.amount }, orderId: a.orderId, orderName: a.orderName,
      successUrl: a.successUrl, failUrl: a.failUrl,
    });
  } catch (e) {
    location.href = a.failUrl + "&code=" + encodeURIComponent(e.code || "ERROR") + "&message=" + encodeURIComponent(e.message || "");
  }
})();
</script></body></html>''';
}

/// 카드사 앱(intent://, ispmobile:// …) 열기. 안드로이드 intent 주소는 scheme 주소로 바꿔 열고, 없으면 마켓으로.
Future<void> openExternalScheme(Uri uri) async {
  if (Platform.isAndroid && uri.scheme == 'intent') {
    final s = uri.toString();
    final hash = s.indexOf('#Intent;');
    final params = hash < 0 ? '' : s.substring(hash + 8);
    String? pick(String k) => RegExp('$k=([^;]+)').firstMatch(params)?.group(1);
    final scheme = pick('scheme');
    final pkg = pick('package');
    final body = s.substring('intent://'.length, hash < 0 ? s.length : hash);
    if (scheme != null && await launchUrl(Uri.parse('$scheme://$body'), mode: LaunchMode.externalApplication).catchError((_) => false)) return;
    if (pkg != null) await launchUrl(Uri.parse('market://details?id=$pkg'), mode: LaunchMode.externalApplication).catchError((_) => false);
    return;
  }
  await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false);
}

class TossPayScreen extends StatefulWidget {
  const TossPayScreen({super.key, required this.orderId, required this.payment});
  final String orderId;
  final Json payment;

  @override
  State<TossPayScreen> createState() => _TossPayScreenState();
}

class _TossPayScreenState extends State<TossPayScreen> {
  late final WebViewController _web;
  bool _confirming = false;

  @override
  void initState() {
    super.initState();
    _web = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(NavigationDelegate(onNavigationRequest: _onNav))
      ..loadHtmlString(
        widget.payment['provider'] == 'payple' ? paypleHtml(widget.payment, widget.orderId) : tossHtml(widget.payment, widget.orderId),
        baseUrl: '${AppConfig.webOrigin}/',
      );
  }

  Future<NavigationDecision> _onNav(NavigationRequest req) async {
    final uri = Uri.tryParse(req.url);
    if (uri == null) return NavigationDecision.prevent;
    final back = readPayReturn(uri, widget.orderId);
    if (back != null) {
      _finish(back);
      return NavigationDecision.prevent;
    }
    if (uri.scheme != 'http' && uri.scheme != 'https' && uri.scheme != 'about' && uri.scheme != 'data') {
      await openExternalScheme(uri);
      return NavigationDecision.prevent;
    }
    return NavigationDecision.navigate;
  }

  Future<void> _finish(({bool ok, bool done, String? paymentKey, String? providerOrderId, int? amount, String? code, String? message}) r) async {
    if (_confirming) return;
    if (!r.ok) {
      Navigator.pop(context, PayResult(false, r.code == 'PAY_PROCESS_CANCELED' ? tr('pay.cancelled') : tr('pay.failed', {'message': r.message ?? ''}).trim()));
      return;
    }
    // 페이플: 서버가 이미 승인했다
    if (r.done) {
      Navigator.pop(context, PayResult(true, tr('pay.done')));
      return;
    }
    setState(() => _confirming = true);
    try {
      await Api.confirmPayment(paymentKey: r.paymentKey ?? '', orderId: r.providerOrderId ?? '', amount: r.amount ?? 0);
      if (mounted) Navigator.pop(context, PayResult(true, tr('pay.done')));
    } catch (e) {
      if (mounted) Navigator.pop(context, PayResult(false, e is ApiException ? e.message : tr('pay.confirm_failed')));
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('step.paid'))),
      body: _confirming
          ? EmptyState(title: tr('app.toss_pay.002'), body: tr('app.toss_pay.003'))
          : Column(children: [
              Expanded(child: WebViewWidget(controller: _web)),
              Container(
                width: double.infinity,
                color: Palette.soft,
                padding: const EdgeInsets.all(10),
                child: Text(tr('app.toss_pay.004'), textAlign: TextAlign.center, style: TextStyle(fontSize: 11.5, color: Palette.mute)),
              ),
            ]),
    );
  }
}
