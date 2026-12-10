import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/widgets.dart';

/// 맞춤 추천 3문항 — ①단계 ②지금 치는 곡(30자) ③방식(여러 개). 모두 선택 사항. 비우고 확인하면 해제.
Future<FitPrefs?> showFitSheet(BuildContext context, FitPrefs? current) => showModalBottomSheet<FitPrefs>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _FitSheet(current ?? const FitPrefs()),
    );

class _FitSheet extends StatefulWidget {
  const _FitSheet(this.init);
  final FitPrefs init;

  @override
  State<_FitSheet> createState() => _FitSheetState();
}

class _FitSheetState extends State<_FitSheet> {
  late String? _level = widget.init.level;
  late final _piece = TextEditingController(text: widget.init.piece);
  late final Set<String> _modes = {...widget.init.modes};

  @override
  void dispose() {
    _piece.dispose();
    super.dispose();
  }

  int get _answered => (_level != null ? 1 : 0) + (_piece.text.trim().isNotEmpty ? 1 : 0) + (_modes.isNotEmpty ? 1 : 0);

  @override
  Widget build(BuildContext context) {
    final label = _answered == 0 ? '고르지 않고 닫기' : _answered < 3 ? '이대로 추천 보기' : '맞춤 추천 보기';
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 22),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          const Text('맞춤 추천', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
          const Note('모두 선택 사항이에요. 고른 내용은 이 기기에만 저장돼요.', top: 4),
          const SectionHeader('1. 지금 단계', top: 20),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final l in FitPrefs.levels)
              PickChip(l.$2, selected: _level == l.$1, onTap: () => setState(() => _level = _level == l.$1 ? null : l.$1)),
          ]),
          const SectionHeader('2. 지금 치는 곡', top: 20),
          TextField(
            controller: _piece,
            maxLength: 30,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(hintText: '예) 쇼팽 발라드 1번'),
          ),
          const Note('그 곡을 많이 지도한 선생님이 먼저 보여요.', top: 0),
          const SectionHeader('3. 원하는 방식 (여러 개)', top: 20),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final m in FitPrefs.modeOptions)
              PickChip(m.$2,
                  selected: _modes.contains(m.$1),
                  onTap: () => setState(() => _modes.contains(m.$1) ? _modes.remove(m.$1) : _modes.add(m.$1))),
          ]),
          const SizedBox(height: 24),
          FilledButton(
            onPressed: () => Navigator.pop(context, FitPrefs(level: _level, piece: _piece.text.trim(), modes: _modes)),
            child: Text(label),
          ),
          if (_answered > 0)
            TextButton(
              onPressed: () => setState(() {
                _level = null;
                _piece.clear();
                _modes.clear();
              }),
              style: TextButton.styleFrom(foregroundColor: Palette.sub),
              child: const Text('모두 지우기'),
            ),
        ]),
      ),
    );
  }
}
