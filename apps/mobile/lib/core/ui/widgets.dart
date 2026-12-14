import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../api/api_client.dart';
import '../util/labels.dart';
import '../i18n/i18n.dart';

export '../util/format.dart';

const pagePad = EdgeInsets.symmetric(horizontal: 22);

// ───────────────────────── 알림 · 실행

void toast(BuildContext context, String msg) {
  final m = ScaffoldMessenger.maybeOf(context);
  m?.hideCurrentSnackBar();
  m?.showSnackBar(SnackBar(content: Text(msg)));
}

String errorText(Object e) => e is ApiException ? e.message : tr('app.widgets.001');

/// 버튼 동작을 실행하고 오류를 토스트로 알린다. 성공하면 true.
Future<bool> runAction(BuildContext context, Future<void> Function() f) async {
  try {
    await f();
    return true;
  } catch (e) {
    if (context.mounted) toast(context, errorText(e));
    return false;
  }
}

Future<bool> confirmDialog(BuildContext context,
    {required String title, String? body, String? ok, String? cancel, bool danger = false}) async {
  final r = await showDialog<bool>(
    context: context,
    builder: (c) => AlertDialog(
      title: Text(title, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700)),
      content: body == null ? null : SingleChildScrollView(child: Text(body, style: const TextStyle(fontSize: 14, height: 1.6, color: Palette.sub))),
      actions: [
        TextButton(onPressed: () => Navigator.pop(c, false), style: TextButton.styleFrom(foregroundColor: Palette.sub), child: Text(cancel ?? tr('common.cancel'))),
        TextButton(
          onPressed: () => Navigator.pop(c, true),
          style: TextButton.styleFrom(foregroundColor: danger ? Palette.danger : Palette.ink),
          child: Text(ok ?? tr('common.ok'), style: const TextStyle(fontWeight: FontWeight.w700)),
        ),
      ],
    ),
  );
  return r ?? false;
}

// ───────────────────────── 불러오기

bool isNotReady(Object? e) => e is ApiException && (e.notReady || e.code == 'no_server');

/// 서버에서 불러오는 화면: 로딩 · 오류('준비 중' 포함) · 다시 시도를 한곳에서 처리한다.
class AsyncView<T> extends StatefulWidget {
  const AsyncView({super.key, required this.load, required this.builder, this.compact = false});

  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data, VoidCallback reload) builder;

  /// 화면 일부(칸 하나)일 때: 로딩 · 오류를 작게
  final bool compact;

  @override
  State<AsyncView<T>> createState() => AsyncViewState<T>();
}

class AsyncViewState<T> extends State<AsyncView<T>> {
  late Future<T> _f = widget.load();

  void reload() => setState(() => _f = widget.load());

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<T>(
      future: _f,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return Padding(
            padding: EdgeInsets.all(widget.compact ? 16 : 40),
            child: const Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))),
          );
        }
        if (snap.hasError) {
          final e = snap.error;
          final nr = isNotReady(e);
          return EmptyState(
            title: nr ? tr('app.widgets.002') : tr('common.load_failed'),
            body: errorText(e!),
            compact: widget.compact,
            action: nr ? null : OutlinedButton(onPressed: reload, child: Text(tr('common.retry'))),
          );
        }
        return widget.builder(context, snap.data as T, reload);
      },
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.title, this.body, this.action, this.compact = false});

  final String title;
  final String? body;
  final Widget? action;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.symmetric(vertical: compact ? 14 : 36, horizontal: 16),
      child: Center(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 14.5, fontWeight: FontWeight.w600, color: Palette.sub)),
          if (body != null && body!.isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(body!, textAlign: TextAlign.center, style: const TextStyle(fontSize: 13, height: 1.5, color: Palette.mute)),
          ],
          if (action != null) ...[const SizedBox(height: 14), SizedBox(width: 180, child: action!)],
        ]),
      ),
    );
  }
}

// ───────────────────────── 글자 · 섹션

/// 섹션 머리 — 12px · 자간 · 오렌지(진한), 오른쪽 가는 줄.
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.text, {super.key, this.trailing, this.top = 28});

  final String text;
  final Widget? trailing;
  final double top;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(top: top, bottom: 12),
      child: Row(children: [
        Text(text, style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 1.4, color: Palette.orangeDark)),
        const SizedBox(width: 10),
        const Expanded(child: Divider(color: Palette.line2, height: 1)),
        if (trailing != null) ...[const SizedBox(width: 8), trailing!],
      ]),
    );
  }
}

class Headline extends StatelessWidget {
  const Headline(this.text, {super.key, this.lead, this.size = 22});

  final String text;
  final String? lead;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Text(text, style: TextStyle(fontSize: size, height: 1.4, fontWeight: FontWeight.w700, color: Palette.ink)),
      if (lead != null && lead!.isNotEmpty) ...[
        const SizedBox(height: 6),
        Text(lead!, style: const TextStyle(fontSize: 13.5, height: 1.6, color: Palette.sub)),
      ],
    ]);
  }
}

class Note extends StatelessWidget {
  const Note(this.text, {super.key, this.color = Palette.mute, this.top = 8});
  final String text;
  final Color color;
  final double top;

  @override
  Widget build(BuildContext context) =>
      Padding(padding: EdgeInsets.only(top: top), child: Text(text, style: TextStyle(fontSize: 12.5, height: 1.55, color: color)));
}

/// 이름 · 값 두 줄 표(dl)
class KeyValues extends StatelessWidget {
  const KeyValues(this.rows, {super.key, this.labelWidth = 84});

  final List<(String, String)> rows;
  final double labelWidth;

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      for (final r in rows)
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 5),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: labelWidth, child: Text(r.$1, style: const TextStyle(fontSize: 13, color: Palette.mute))),
            Expanded(child: Text(r.$2, style: const TextStyle(fontSize: 13.5, color: Palette.ink, height: 1.45))),
          ]),
        ),
    ]);
  }
}

// ───────────────────────── 상자 · 카드

class LineCard extends StatelessWidget {
  const LineCard({super.key, required this.child, this.onTap, this.highlight = false, this.dashed = false, this.margin = const EdgeInsets.only(top: 10)});

  final Widget child;
  final VoidCallback? onTap;

  /// 수정 요청 같은 강조(오렌지 테두리 · 연한 바탕)
  final bool highlight;

  /// 작성 중(연한 회색 바탕)
  final bool dashed;
  final EdgeInsets margin;

  @override
  Widget build(BuildContext context) {
    final bg = highlight ? const Color(0xFFFFF7F4) : dashed ? const Color(0xFFF8F8F6) : Palette.paper;
    return Padding(
      padding: margin,
      child: Material(
        color: bg,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(Radii.card),
          side: BorderSide(color: highlight ? Palette.orange : Palette.line2),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(onTap: onTap, child: Padding(padding: const EdgeInsets.all(15), child: child)),
      ),
    );
  }
}

class SoftBox extends StatelessWidget {
  const SoftBox({super.key, required this.child, this.color = Palette.soft, this.margin = const EdgeInsets.only(top: 10)});

  final Widget child;
  final Color color;
  final EdgeInsets margin;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      margin: margin,
      padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 14),
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(Radii.card)),
      child: DefaultTextStyle.merge(style: const TextStyle(fontSize: 13.5, color: Palette.sub, height: 1.55), child: child),
    );
  }
}

// ───────────────────────── 배지 · 칩 · 탭

Color toneColor(Tone t) => switch (t) {
      Tone.ink => Palette.ink,
      Tone.orange => Palette.orangeDark,
      Tone.red => Palette.danger,
      Tone.green => Palette.ok,
      Tone.mute => Palette.mute,
    };

class Badge2 extends StatelessWidget {
  const Badge2(this.text, {super.key, this.tone = Tone.mute, this.filled = false});

  final String text;
  final Tone tone;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final c = toneColor(tone);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2.5),
      decoration: BoxDecoration(
        color: filled ? c : Colors.transparent,
        border: Border.all(color: c),
        borderRadius: BorderRadius.circular(6),
      ),
      child: Text(text, style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w600, color: filled ? Colors.white : c)),
    );
  }
}

class OrderStatusBadge extends StatelessWidget {
  const OrderStatusBadge(this.status, {super.key, this.role = 'buyer'});
  final String? status;
  final String role;

  @override
  Widget build(BuildContext context) {
    final s = statusOf(status);
    return Badge2(s.of(role), tone: s.tone, filled: s.tone == Tone.ink);
  }
}

/// 고르는 칩(기본 흰 바탕 + 선, 고르면 먹 바탕 + 흰 글자)
class PickChip extends StatelessWidget {
  const PickChip(this.label, {super.key, required this.selected, required this.onTap, this.count});

  final String label;
  final bool selected;
  final VoidCallback onTap;
  final int? count;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(999),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 13, vertical: 8),
        decoration: BoxDecoration(
          color: selected ? Palette.ink : Palette.paper,
          border: Border.all(color: selected ? Palette.ink : Palette.line),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Text(count == null ? label : '$label $count',
            style: TextStyle(fontSize: 13, fontWeight: selected ? FontWeight.w600 : FontWeight.w400, color: selected ? Colors.white : Palette.ink)),
      ),
    );
  }
}

/// 밑줄 탭(선택 탭 아래 오렌지 줄)
class UnderlineTabs extends StatelessWidget {
  const UnderlineTabs({super.key, required this.labels, required this.index, required this.onChanged, this.scroll = false});

  final List<String> labels;
  final int index;
  final ValueChanged<int> onChanged;
  final bool scroll;

  @override
  Widget build(BuildContext context) {
    final items = [
      for (var i = 0; i < labels.length; i++)
        InkWell(
          onTap: () => onChanged(i),
          child: Container(
            padding: const EdgeInsets.fromLTRB(2, 10, 2, 9),
            margin: const EdgeInsets.only(right: 18),
            decoration: BoxDecoration(border: Border(bottom: BorderSide(color: i == index ? Palette.orange : Colors.transparent, width: 2))),
            child: Text(labels[i],
                style: TextStyle(fontSize: 15, fontWeight: i == index ? FontWeight.w700 : FontWeight.w400, color: i == index ? Palette.ink : Palette.mute)),
          ),
        ),
    ];
    final row = Row(children: items);
    return Container(
      decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
      child: scroll ? SingleChildScrollView(scrollDirection: Axis.horizontal, child: row) : row,
    );
  }
}

/// 세그먼트(장르 2분할 · 서비스 탭 3분할)
class Segmented extends StatelessWidget {
  const Segmented({super.key, required this.labels, required this.index, required this.onChanged});

  final List<String> labels;
  final int index;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(3),
      decoration: BoxDecoration(color: Palette.soft, borderRadius: BorderRadius.circular(Radii.control + 2)),
      child: Row(children: [
        for (var i = 0; i < labels.length; i++)
          Expanded(
            child: GestureDetector(
              onTap: () => onChanged(i),
              child: Container(
                alignment: Alignment.center,
                padding: const EdgeInsets.symmetric(vertical: 9),
                decoration: BoxDecoration(color: i == index ? Palette.ink : Colors.transparent, borderRadius: BorderRadius.circular(Radii.control)),
                child: Text(labels[i],
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: i == index ? Colors.white : Palette.sub)),
              ),
            ),
          ),
      ]),
    );
  }
}

/// 진행 단계(점 + 선, 지난 단계 오렌지)
class StepsBar extends StatelessWidget {
  const StepsBar({super.key, required this.labels, required this.current});

  final List<String> labels;
  final int current;

  @override
  Widget build(BuildContext context) {
    return Row(children: [
      for (var i = 0; i < labels.length; i++)
        Expanded(
          child: Column(children: [
            Row(children: [
              Expanded(child: Container(height: 1, color: i == 0 ? Colors.transparent : (i <= current ? Palette.orange : Palette.line))),
              Container(
                width: 8,
                height: 8,
                decoration: BoxDecoration(shape: BoxShape.circle, color: i <= current ? Palette.orange : Palette.line),
              ),
              Expanded(child: Container(height: 1, color: i == labels.length - 1 ? Colors.transparent : (i < current ? Palette.orange : Palette.line))),
            ]),
            const SizedBox(height: 6),
            Text(labels[i],
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: 11, fontWeight: i == current ? FontWeight.w700 : FontWeight.w400, color: i <= current ? Palette.ink : Palette.mute)),
          ]),
        ),
    ]);
  }
}

// ───────────────────────── 버튼

enum BtnKind { primary, secondary, danger, small }

/// 누르는 동안 '처리 중'으로 막고, 오류는 토스트로 알리는 버튼. 화면마다 검정(primary) 버튼은 하나만.
class BusyButton extends StatefulWidget {
  const BusyButton(this.label, {super.key, required this.onPressed, this.kind = BtnKind.primary, this.icon});

  final String label;
  final Future<void> Function()? onPressed;
  final BtnKind kind;
  final IconData? icon;

  @override
  State<BusyButton> createState() => _BusyButtonState();
}

class _BusyButtonState extends State<BusyButton> {
  bool _busy = false;

  Future<void> _run() async {
    setState(() => _busy = true);
    await runAction(context, widget.onPressed!);
    if (mounted) setState(() => _busy = false);
  }

  @override
  Widget build(BuildContext context) {
    final onTap = widget.onPressed == null || _busy ? null : _run;
    final child = _busy
        ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Palette.mute))
        : Row(mainAxisSize: MainAxisSize.min, children: [
            if (widget.icon != null) ...[Icon(widget.icon, size: 18), const SizedBox(width: 6)],
            Flexible(child: Text(widget.label, overflow: TextOverflow.ellipsis)),
          ]);
    return switch (widget.kind) {
      BtnKind.primary => FilledButton(onPressed: onTap, child: child),
      BtnKind.secondary => OutlinedButton(onPressed: onTap, child: child),
      BtnKind.danger => OutlinedButton(onPressed: onTap, style: OutlinedButton.styleFrom(foregroundColor: Palette.orange), child: child),
      BtnKind.small => OutlinedButton(
          onPressed: onTap,
          style: OutlinedButton.styleFrom(
            minimumSize: const Size(0, 34),
            padding: const EdgeInsets.symmetric(horizontal: 12),
            textStyle: const TextStyle(fontFamily: fontFamily, fontSize: 12.5, fontWeight: FontWeight.w600),
          ),
          child: child),
    };
  }
}

/// 화면 아래 고정 CTA
class BottomCta extends StatelessWidget {
  const BottomCta({super.key, required this.child, this.note});
  final Widget child;
  final String? note;

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(color: Palette.paper, border: Border(top: BorderSide(color: Palette.line2))),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(22, 10, 22, 10),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            if (note != null) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(note!, style: const TextStyle(fontSize: 12, color: Palette.mute))),
            child,
          ]),
        ),
      ),
    );
  }
}

// ───────────────────────── 사진 · 로고

class Avatar extends StatelessWidget {
  const Avatar({super.key, this.name, this.url, this.size = 48, this.radius});

  final String? name;
  final String? url;
  final double size;
  final double? radius;

  @override
  Widget build(BuildContext context) {
    final r = BorderRadius.circular(radius ?? size / 2);
    final initial = (name == null || name!.isEmpty) ? '·' : name!.characters.first;
    final fallback = Container(
      width: size,
      height: size,
      alignment: Alignment.center,
      decoration: BoxDecoration(color: Palette.soft, borderRadius: r),
      child: Text(initial, style: TextStyle(fontSize: size * .38, fontWeight: FontWeight.w600, color: Palette.sub)),
    );
    if (url == null || url!.isEmpty) return fallback;
    return ClipRRect(
      borderRadius: r,
      child: Image.network(url!, width: size, height: size, fit: BoxFit.cover, errorBuilder: (_, _, _) => fallback),
    );
  }
}

class LogoMark extends StatelessWidget {
  const LogoMark({super.key, this.height = 26});
  final double height;

  @override
  Widget build(BuildContext context) =>
      Image.asset('assets/brand/logo_mark.png', height: height, semanticLabel: 'Lesson Link', errorBuilder: (_, _, _) => const Wordmark());
}

class Wordmark extends StatelessWidget {
  const Wordmark({super.key, this.size = 20, this.color = Palette.ink});
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => Text.rich(
        TextSpan(children: [
          TextSpan(text: 'Lesson ', style: TextStyle(color: color)),
          const TextSpan(text: 'Link', style: TextStyle(color: Palette.orange)),
        ]),
        style: TextStyle(fontSize: size, fontWeight: FontWeight.w700, letterSpacing: -.2),
      );
}
