import 'package:material_ui/material_ui.dart';

import '../pro/profile_v14_screen.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../pro/credentials_editor.dart';
import '../../core/i18n/i18n.dart';

/// 선생님 가입 — 1 기본 정보 · 2 가르치는 분야 · 3 경력 · 서류 · 영상 → 심사 신청. 가격은 승인 뒤 내 정보에서.
class JoinScreen extends StatefulWidget {
  const JoinScreen({super.key});

  @override
  State<JoinScreen> createState() => _JoinScreenState();
}

class _JoinScreenState extends State<JoinScreen> {
  final _name = TextEditingController();
  final _headline = TextEditingController();
  final _bio = TextEditingController();
  // 추천 코드(선택): 심사를 한 번도 받지 않은 작성 중일 때만, 한 번 정하면 바꿀 수 없다
  final _ref = TextEditingController();
  final Set<String> _picked = {};
  Json? _profile;
  // 출시 전 사전 등록을 받는 중인지(서버 정책값)
  bool _preOpen = false;
  int _key = 0;

  Future<(List<Json>, Json?)> _load() async {
    final cats = [for (final c in ((await Api.categories())['categories'] as List? ?? const [])) (c as Map).cast<String, dynamic>()];
    Json? p;
    try {
      final r = await Api.myExpertProfile();
      p = (r['profile'] as Map?)?.cast<String, dynamic>();
      _preOpen = r['preregistrationOpen'] == true;
    } on ApiException catch (e) {
      if (e.status != 404) rethrow;
    }
    _profile = p;
    _name.text = '${p?['displayName'] ?? auth.user?.displayName ?? ''}';
    _headline.text = '${p?['headline'] ?? ''}';
    _bio.text = '${p?['bio'] ?? ''}';
    _picked
      ..clear()
      ..addAll([for (final c in (p?['categories'] as List? ?? const [])) '${(c as Map)['id']}']);
    if ((p?['status'] as String?) != auth.expertStatus) auth.refresh();
    return (cats, p);
  }

  @override
  void dispose() {
    _name.dispose();
    _headline.dispose();
    _bio.dispose();
    _ref.dispose();
    super.dispose();
  }

  Json get _body => {
        if (_name.text.trim().isNotEmpty) 'displayName': _name.text.trim(),
        'headline': _headline.text.trim(),
        'bio': _bio.text.trim(),
        'categoryIds': _picked.toList(),
        if (_ref.text.trim().isNotEmpty && _profile?['referrer'] == null) 'referralCode': _ref.text.trim(),
      };

  Future<void> _save() async {
    final r = _profile == null ? await Api.createExpertProfile(_body) : await Api.updateExpertProfile(_body);
    _profile = (r['profile'] as Map).cast<String, dynamic>();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('header.become_teacher'))),
      body: AsyncView<(List<Json>, Json?)>(
        key: ValueKey(_key),
        load: _load,
        builder: (context, d, _) {
          final p = d.$2;
          final st = p?['status'] as String?;
          final editable = p == null || st == 'draft' || st == 'rejected';
          final referrer = (p?['referrer'] as Map?)?.cast<String, dynamic>();
          final refEditable = referrer == null && (p == null || (st == 'draft' && p['reviewNote'] == null));
          final genres = d.$1.where((c) => c['parentId'] == null).toList();
          return StatefulBuilder(
            builder: (context, set) => ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
              Headline(
                st == 'approved' ? tr('join.approved_title') : st == 'pending' ? tr('join.pending_title') : tr('header.become_teacher'),
                lead: st == 'pending'
                    ? tr('join.pending_body')
                    : st == 'approved'
                        ? tr('app.join.001')
                        : tr('join.start_body'),
              ),
              if (_preOpen && st != 'approved')
                LineCard(highlight: true, child: Text(tr('app.join.002'))),
              if (p?['preregistered'] == true) Padding(padding: EdgeInsets.only(top: 10), child: Align(alignment: Alignment.centerLeft, child: Badge2(tr('join.prereg'), tone: Tone.green))),
              if (st != null) Padding(padding: const EdgeInsets.only(top: 10), child: Align(alignment: Alignment.centerLeft, child: Badge2(expertStatus[st]?.$1 ?? st, tone: expertStatus[st]?.$2 ?? Tone.mute))),
              if ((st == 'rejected' || st == 'draft') && p?['reviewNote'] != null)
                LineCard(highlight: true, child: Text(tr('app.join.003', {'st': st == 'rejected' ? tr('join.reject_reason') : tr('join.revoked'), 'p': p!['reviewNote']}))),
              SectionHeader(tr('app.join.004')),
              TextField(controller: _name, enabled: editable, maxLength: 30, decoration: InputDecoration(labelText: tr('pro.185'))),
              const SizedBox(height: 6),
              TextField(controller: _headline, enabled: editable, maxLength: 40, decoration: InputDecoration(labelText: tr('join.headline'), hintText: tr('app.join.005'))),
              const SizedBox(height: 6),
              TextField(
                controller: _bio,
                enabled: editable,
                maxLength: 800,
                minLines: 3,
                maxLines: 6,
                decoration: InputDecoration(labelText: tr('join.bio'), hintText: tr('join.bio_placeholder'), alignLabelWithHint: true),
              ),
              SectionHeader(tr('app.join.006')),
              if (genres.isEmpty) Note(tr('app.join.007'), top: 0),
              for (final g in genres) ...[
                Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text(trData(g['name']), style: const TextStyle(fontSize: 12.5, color: Palette.mute))),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final c in d.$1.where((c) => c['parentId'] == g['id']).isEmpty ? [g] : d.$1.where((c) => c['parentId'] == g['id']))
                    PickChip(trData(c['name']), selected: _picked.contains(c['id']), onTap: () {
                      if (!editable) return;
                      set(() {
                        if (_picked.contains(c['id'])) {
                          _picked.remove(c['id']);
                        } else if (_picked.length >= 10) {
                          toast(context, tr('join.max_fields'));
                        } else {
                          _picked.add('${c['id']}');
                        }
                      });
                    }),
                ]),
              ],
              // 앱 v14 선생님 가입: 레슨 대상 · 학력 · 경력 · 수상 · 소개는 '선생님 정보' 화면에서 쓴다(웹 가입 7단계와 같은 값)
              SectionHeader(tr('app.join.008')),
              if (p == null)
                Note(tr('app.join.009'), top: 0)
              else
                OutlinedButton(
                  onPressed: editable ? () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ProfileV14Screen())) : null,
                  child: Text(tr('app.join.010')),
                ),
              SectionHeader(tr('app.join.011')),
              if (p == null)
                Note(tr('join.save_first'), top: 0)
              else
                CredentialsEditor(editable: st != 'pending' && st != 'suspended'),
              if (referrer != null) ...[
                SectionHeader(tr('join.referrer')),
                Note(tr('app.join.012', {'referrer': referrer['displayName'] ?? tr('join.unnamed')}), top: 0),
              ] else if (refEditable) ...[
                SectionHeader(tr('app.join.013')),
                TextField(
                  controller: _ref,
                  maxLength: 16,
                  textCapitalization: TextCapitalization.characters,
                  decoration: InputDecoration(hintText: tr('join.ref_placeholder')),
                ),
                Note(tr('join.ref_note'), top: 0),
              ],
              const SizedBox(height: 24),
              if (editable) ...[
                BusyButton(tr('my.save'), kind: BtnKind.secondary, onPressed: () async {
                  final first = _profile == null;
                  await _save();
                  if (!context.mounted) return;
                  toast(context, tr('notes.saved'));
                  if (first) setState(() => _key++);
                }),
                const SizedBox(height: 8),
                BusyButton(tr('join.apply'), onPressed: () async {
                  await _save();
                  await Api.submitExpertProfile();
                  await auth.refresh();
                  if (!context.mounted) return;
                  toast(context, tr('join.applied'));
                  setState(() => _key++);
                }),
                Note(tr('app.join.014')),
              ] else if (st == 'approved')
                FilledButton(
                  onPressed: () {
                    auth.setTeacherMode(true);
                    Navigator.of(context).popUntil((r) => r.isFirst);
                  },
                  child: Text(tr('join.to_teacher_mode')),
                )
              else
                Note(tr('join.locked')),
            ]),
          );
        },
      ),
    );
  }
}
