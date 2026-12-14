import 'package:material_ui/material_ui.dart';

import 'i18n.dart';
import 'strings.g.dart';

/// 설정 목록의 '언어' 줄. 누르면 언어 목록이 열리고, 고르면 앱 전체가 새 언어로 다시 그려진다.
class LanguageTile extends StatelessWidget {
  const LanguageTile({super.key});

  @override
  Widget build(BuildContext context) {
    return ListTile(
      contentPadding: EdgeInsets.zero,
      leading: const Icon(Icons.language, size: 21),
      title: Text(tr('lang.label'), style: const TextStyle(fontSize: 14.5)),
      trailing: Text(langNames[i18n.lang] ?? i18n.lang, style: const TextStyle(fontSize: 13.5)),
      onTap: () => showModalBottomSheet<void>(
        context: context,
        builder: (ctx) => SafeArea(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            for (final l in kLangs)
              ListTile(
                title: Text(langNames[l] ?? l),
                trailing: l == i18n.lang ? const Icon(Icons.check) : null,
                onTap: () {
                  Navigator.of(ctx).pop();
                  i18n.set(l);
                },
              ),
          ]),
        ),
      ),
    );
  }
}
