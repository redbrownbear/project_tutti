import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../login/login_screen.dart';
import 'order_screen.dart';
import '../../core/i18n/i18n.dart';

/// 주문 한 줄(수강생: 내 코멘트와 레슨 / 선생님: 받은 요청)
class OrderCard extends StatelessWidget {
  const OrderCard(this.o, {super.key, this.role = 'buyer', this.onChanged});
  final Json o;
  final String role;
  final VoidCallback? onChanged;

  @override
  Widget build(BuildContext context) {
    final s = (o['service'] as Map?)?.cast<String, dynamic>() ?? const {};
    final status = o['status'] as String?;
    final lesson = s['kind'] == 'lesson';
    final due = role == 'expert' && ['submitted', 'in_review'].contains(status) ? dDay(o['dueAt']) : null;
    final urgent = due != null && (due == 'D-day' || due == tr('date.closed') || due == 'D-1');
    final who = role == 'expert' ? (lesson ? tr('app.orders.001') : tr('orders.008')) : tr('app.orders.002', {'s': s['expertDisplayName'] ?? ''});
    return LineCard(
      highlight: role == 'expert' && status == 'revision_requested',
      dashed: role == 'expert' && status == 'in_review',
      onTap: () async {
        await push(context, OrderScreen(orderId: '${o['id']}'));
        onChanged?.call();
      },
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          OrderStatusBadge(displayStatus(o), role: role),
          if (lesson) ...[const SizedBox(width: 6), Badge2(tr('nav.pro_lesson_tab'))],
          const Spacer(),
          if (due != null) Text(due, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: urgent ? Palette.danger : Palette.sub)),
        ]),
        const SizedBox(height: 8),
        Text('${s['title'] ?? tr('method.comment')}', style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600)),
        const SizedBox(height: 3),
        Text(tr('app.orders.003', {'who': who, 'Map': trData((s['category'] as Map?)?['name']), 'o': dateText(o['createdAt'])}),
            style: const TextStyle(fontSize: 12, color: Palette.mute)),
      ]),
    );
  }
}

/// 상태 묶음 탭이 있는 주문 목록. 탭: (이름, 이 탭에 들어가는지)
class OrderList extends StatefulWidget {
  const OrderList({super.key, required this.role, required this.tabs, this.kind, this.empty, this.header});

  final String role;
  final String? kind;
  final List<(String, bool Function(Json))> tabs;
  final String? empty;
  final Widget? header;

  @override
  State<OrderList> createState() => OrderListState();
}

class OrderListState extends State<OrderList> {
  int _tab = 0;
  final List<Json> _orders = [];
  String? _cursor;
  bool _loading = true;
  Object? _error;

  @override
  void initState() {
    super.initState();
    reload();
  }

  Future<void> reload() async {
    _orders.clear();
    _cursor = null;
    await _more();
  }

  Future<void> _more() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await Api.orders(role: widget.role, kind: widget.kind, cursor: _cursor);
      _orders.addAll([for (final o in (r['orders'] as List? ?? const [])) (o as Map).cast<String, dynamic>()]);
      _cursor = r['nextCursor'] as String?;
    } catch (e) {
      _error = e;
    }
    if (mounted) setState(() => _loading = false);
  }

  @override
  Widget build(BuildContext context) {
    final pick = widget.tabs[_tab].$2;
    final shown = _orders.where(pick).toList();
    return RefreshIndicator(
      onRefresh: reload,
      child: ListView(padding: const EdgeInsets.fromLTRB(22, 0, 22, 40), children: [
        ?widget.header,
        UnderlineTabs(
          labels: [for (final t in widget.tabs) '${t.$1} ${_orders.where(t.$2).length}'],
          index: _tab,
          onChanged: (i) => setState(() => _tab = i),
        ),
        if (_error != null && _orders.isEmpty)
          EmptyState(title: isNotReady(_error) ? tr('app.orders.004') : tr('common.load_failed'), body: errorText(_error!), action: OutlinedButton(onPressed: reload, child: Text(tr('common.retry'))))
        else if (!_loading && shown.isEmpty)
          EmptyState(title: widget.empty ?? tr('orders.017'))
        else
          for (final o in shown) OrderCard(o, role: widget.role, onChanged: reload),
        if (_loading) const Padding(padding: EdgeInsets.all(28), child: Center(child: CircularProgressIndicator(strokeWidth: 2))),
        if (!_loading && _cursor != null) Padding(padding: const EdgeInsets.only(top: 14), child: OutlinedButton(onPressed: _more, child: Text(tr('common.more')))),
      ]),
    );
  }
}

/// 수강생 탭 '내 수업'(앱 v14) — 전체 · 코멘트 · 온라인 · 대면(노트 구매는 마이 › 결제 내역)
class MyOrdersScreen extends StatelessWidget {
  const MyOrdersScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('nav.my_lessons')), centerTitle: false),
      body: ListenableBuilder(
        listenable: auth,
        builder: (context, _) => !auth.loggedIn
            ? EmptyState(
                title: tr('app.orders.005'),
                action: FilledButton(onPressed: () => push(context, const LoginScreen()), child: Text(tr('header.login'))),
              )
            : OrderList(
                key: ValueKey(auth.user?.id),
                role: 'buyer',
                empty: tr('orders.017'),
                tabs: [
                  (tr('home.all'), (o) => _kindOf(o) != 'note'),
                  (tr('method.comment'), (o) => _kindOf(o) == 'crit'),
                  (tr('method.online'), (o) => _kindOf(o) == 'lesson' && (o['lesson'] as Map?)?['mode'] == 'online'),
                  (tr('method.offline'), (o) => _kindOf(o) == 'lesson' && (o['lesson'] as Map?)?['mode'] == 'offline'),
                ],
              ),
      ),
    );
  }
}

String _kindOf(Map o) => '${(o['service'] as Map?)?['kind'] ?? 'crit'}';
