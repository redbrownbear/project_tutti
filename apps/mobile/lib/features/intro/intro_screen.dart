import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/widgets.dart';
import '../../core/i18n/i18n.dart';

/// 처음 켰을 때 한 번 보이는 소개 3장. 끝내면 [onDone].
class IntroScreen extends StatefulWidget {
  const IntroScreen({super.key, required this.onDone});
  final VoidCallback onDone;

  @override
  State<IntroScreen> createState() => _IntroScreenState();
}

class _IntroScreenState extends State<IntroScreen> {
  static List<(String, String, IconData)> get pages => [
    (tr('app.intro.001'), tr('app.intro.002'), Icons.music_note_outlined),
    (tr('app.intro.003'), tr('app.intro.004'), Icons.search),
    (tr('app.intro.005'), tr('app.intro.006'), Icons.videocam_outlined),
  ];
  final _pc = PageController();
  int _i = 0;

  @override
  void dispose() {
    _pc.dispose();
    super.dispose();
  }

  Future<void> _done() async {
    await LocalFlags.setIntroSeen();
    widget.onDone();
  }

  @override
  Widget build(BuildContext context) {
    final last = _i == pages.length - 1;
    return Scaffold(
      body: SafeArea(
        child: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 12, 8, 0),
            child: Row(children: [
              const LogoMark(height: 22),
              const Spacer(),
              TextButton(onPressed: _done, child: Text(tr('onboard.skip'), style: TextStyle(color: Palette.mute))),
            ]),
          ),
          Expanded(
            child: PageView(
              controller: _pc,
              onPageChanged: (i) => setState(() => _i = i),
              children: [
                for (final p in pages)
                  Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 28),
                    child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Container(
                        width: 64,
                        height: 64,
                        decoration: BoxDecoration(color: Palette.orangeTint, borderRadius: BorderRadius.circular(Radii.card)),
                        child: Icon(p.$3, color: Palette.orange, size: 30),
                      ),
                      const SizedBox(height: 28),
                      Text(p.$1, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w700, height: 1.35)),
                      const SizedBox(height: 14),
                      Text(p.$2, style: const TextStyle(fontSize: 15, height: 1.6, color: Palette.sub)),
                    ]),
                  ),
              ],
            ),
          ),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            for (var k = 0; k < pages.length; k++)
              AnimatedContainer(
                duration: const Duration(milliseconds: 200),
                margin: const EdgeInsets.symmetric(horizontal: 3),
                width: k == _i ? 18 : 6,
                height: 6,
                decoration: BoxDecoration(color: k == _i ? Palette.ink : Palette.line, borderRadius: BorderRadius.circular(3)),
              ),
          ]),
          Padding(
            padding: const EdgeInsets.fromLTRB(22, 24, 22, 20),
            child: SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: last ? _done : () => _pc.nextPage(duration: const Duration(milliseconds: 250), curve: Curves.easeOut),
                child: Text(last ? tr('login.start') : tr('common.next')),
              ),
            ),
          ),
        ]),
      ),
    );
  }
}
