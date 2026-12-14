import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/state/prefs.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../login/login_screen.dart';
import '../teacher/teacher_screen.dart';
import '../../core/i18n/i18n.dart';

/// 선생님 카드에 쓰는 값. 목록 응답에 없는 값(사진 · 평점 · 최저가)은 서버가 보내 줄 때만 보인다.
class ExpertCard {
  ExpertCard(this.j);
  final Json j;

  String get id => '${j['id']}';
  String get name => (j['displayName'] as String?)?.isNotEmpty == true ? j['displayName'] as String : tr('home.no_name');
  String get headline => (j['oneLiner'] ?? j['headline'] ?? '') as String;
  List<String> get categories => [for (final c in (j['categories'] as List? ?? const [])) trData((c as Map)['name'])];
  String? get photoUrl => (j['photoUrl'] ?? j['avatarUrl'] ?? j['photo']) as String?;
  num? get rating => (j['ratingAvg'] ?? j['averageStars'] ?? j['rating']) as num?;
  int? get reviewCount => (j['reviewCount'] as num?)?.toInt();
  num? get minPrice => (j['minPriceKrw'] ?? j['priceFromKrw']) as num?;
  bool get verified => j['verified'] == true;
  bool get isNew => j['isNew'] == true;
  bool get offline => j['hasOffline'] == true || j['offline'] == true;
  Json? get hobbyCard => (j['hobbyCard'] as Map?)?.cast<String, dynamic>();

  String get ratingText {
    if (reviewCount == 0) return tr('home.no_reviews');
    if (rating == null) return '';
    return '★ ${rating!.toStringAsFixed(1)}${reviewCount != null ? tr('app.expert_widgets.001', {'reviewCount': reviewCount}) : ''}';
  }
}

Future<void> toggleFavorite(BuildContext context, String expertId) async {
  if (!auth.loggedIn) {
    await push(context, const LoginScreen());
    return;
  }
  await runAction(context, () async {
    final on = await favorites.toggle(expertId);
    if (context.mounted) toast(context, on ? tr('teacher.fav_done') : tr('teacher.unfav_done'));
  });
}

class FavHeart extends StatelessWidget {
  const FavHeart(this.expertId, {super.key, this.size = 26, this.onPhoto = true});
  final String expertId;
  final double size;
  final bool onPhoto;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: favorites,
      builder: (context, _) {
        final on = favorites.has(expertId);
        return Semantics(
          button: true,
          label: on ? tr('my.unfav') : tr('teacher.fav'),
          child: GestureDetector(
            onTap: () => toggleFavorite(context, expertId),
            child: Container(
              width: size,
              height: size,
              decoration: onPhoto ? const BoxDecoration(color: Color(0xE6FFFFFF), shape: BoxShape.circle) : null,
              child: Icon(on ? Icons.favorite : Icons.favorite_border, size: size * .6, color: on ? Palette.orange : Palette.sub),
            ),
          ),
        );
      },
    );
  }
}

/// 홈 가로 줄 카드(폭 104, 정사각 사진)
class ExpertMiniCard extends StatelessWidget {
  const ExpertMiniCard(this.e, {super.key, this.tag});
  final ExpertCard e;
  final String? tag;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 104,
      child: InkWell(
        onTap: () => push(context, TeacherScreen(expertId: e.id)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Stack(children: [
            Avatar(name: e.name, url: e.photoUrl, size: 104, radius: Radii.card),
            Positioned(right: 5, top: 5, child: FavHeart(e.id)),
            if (tag != null || e.isNew)
              Positioned(
                left: 6,
                bottom: 6,
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(color: e.isNew ? Palette.ink : Palette.paper, borderRadius: BorderRadius.circular(4)),
                  child: Text(tag ?? 'NEW', style: TextStyle(fontSize: 10, fontWeight: FontWeight.w700, color: e.isNew ? Colors.white : Palette.ink)),
                ),
              ),
          ]),
          const SizedBox(height: 7),
          Text(e.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w700)),
          if (e.headline.isNotEmpty)
            Text(e.headline, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: Palette.sub)),
          if (e.ratingText.isNotEmpty) Text(e.ratingText, style: const TextStyle(fontSize: 11.5, color: Palette.mute)),
        ]),
      ),
    );
  }
}

/// 결과 목록 한 줄(사진 · 이름 · 직함 · 분야 · 평점 · 최저가)
class ExpertRow extends StatelessWidget {
  const ExpertRow(this.e, {super.key, this.hobby = false});
  final ExpertCard e;
  final bool hobby;

  @override
  Widget build(BuildContext context) {
    final hc = e.hobbyCard;
    return InkWell(
      onTap: () => push(context, TeacherScreen(expertId: e.id)),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 14),
        decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Avatar(name: e.name, url: e.photoUrl, size: 64, radius: Radii.card),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Flexible(child: Text(e.name, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700))),
                if (e.verified) ...[const SizedBox(width: 6), Badge2(tr('credentials.041'), tone: Tone.green)],
                if (e.isNew) ...[const SizedBox(width: 6), const Badge2('NEW', tone: Tone.ink, filled: true)],
              ]),
              const SizedBox(height: 3),
              if (hobby && hc?['message'] != null)
                Text('“${hc!['message']}”', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Palette.sub))
              else if (e.headline.isNotEmpty)
                Text(e.headline, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13, color: Palette.sub)),
              const SizedBox(height: 5),
              Wrap(spacing: 8, runSpacing: 4, children: [
                if (e.categories.isNotEmpty) Text(e.categories.take(3).join(' · '), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                if (e.ratingText.isNotEmpty) Text(e.ratingText, style: const TextStyle(fontSize: 12, color: Palette.mute)),
                if (e.minPrice != null)
                  Text(tr('app.expert_widgets.003', {'hobby': hobby ? tr('app.expert_widgets.002') : '', 'minPrice': wonShort(e.minPrice)}),
                      style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: Palette.ink)),
              ]),
            ]),
          ),
          FavHeart(e.id, onPhoto: false),
        ]),
      ),
    );
  }
}
