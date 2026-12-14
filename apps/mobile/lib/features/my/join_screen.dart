import 'package:material_ui/material_ui.dart';

import '../pro/profile_v14_screen.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/ui/widgets.dart';
import '../../core/util/labels.dart';
import '../pro/credentials_editor.dart';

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
      appBar: AppBar(title: const Text('선생님으로 시작하기')),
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
                st == 'approved' ? '선생님 심사가 승인됐어요' : st == 'pending' ? '심사 신청이 완료됐어요' : '선생님으로 시작하기',
                lead: st == 'pending'
                    ? '운영팀이 확인하고 있어요. 결과는 알림으로 알려 드려요.'
                    : st == 'approved'
                        ? '선생님 모드에서 가격을 정하고 받은 요청을 관리하세요.'
                        : '어떤 분야를 가르치는지와 소개를 적고 심사를 신청해 주세요.',
              ),
              if (_preOpen && st != 'approved')
                const LineCard(highlight: true, child: Text('출시 전 사전 등록 중이에요\n지금 신청하면 출시 전에 미리 심사해 드려요.')),
              if (p?['preregistered'] == true) const Padding(padding: EdgeInsets.only(top: 10), child: Align(alignment: Alignment.centerLeft, child: Badge2('사전 등록', tone: Tone.green))),
              if (st != null) Padding(padding: const EdgeInsets.only(top: 10), child: Align(alignment: Alignment.centerLeft, child: Badge2(expertStatus[st]?.$1 ?? st, tone: expertStatus[st]?.$2 ?? Tone.mute))),
              if ((st == 'rejected' || st == 'draft') && p?['reviewNote'] != null)
                LineCard(highlight: true, child: Text('${st == 'rejected' ? '반려 사유' : '선생님 자격이 해제됐어요'}\n${p!['reviewNote']}\n내용을 고쳐 다시 심사를 신청할 수 있어요.')),
              const SectionHeader('1. 기본 정보'),
              TextField(controller: _name, enabled: editable, maxLength: 30, decoration: const InputDecoration(labelText: '활동 이름')),
              const SizedBox(height: 6),
              TextField(controller: _headline, enabled: editable, maxLength: 40, decoration: const InputDecoration(labelText: '한 줄 소개', hintText: '예: 피아니스트 · 음대 출강')),
              const SizedBox(height: 6),
              TextField(
                controller: _bio,
                enabled: editable,
                maxLength: 800,
                minLines: 3,
                maxLines: 6,
                decoration: const InputDecoration(labelText: '자기소개', hintText: '수강생에게 어떤 점을 봐 드리는지 적어 주세요', alignLabelWithHint: true),
              ),
              const SectionHeader('2. 가르치는 분야 (10개까지)'),
              if (genres.isEmpty) const Note('아직 열린 분야가 없어요.', top: 0),
              for (final g in genres) ...[
                Padding(padding: const EdgeInsets.symmetric(vertical: 6), child: Text('${g['name']}', style: const TextStyle(fontSize: 12.5, color: Palette.mute))),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final c in d.$1.where((c) => c['parentId'] == g['id']).isEmpty ? [g] : d.$1.where((c) => c['parentId'] == g['id']))
                    PickChip('${c['name']}', selected: _picked.contains(c['id']), onTap: () {
                      if (!editable) return;
                      set(() {
                        if (_picked.contains(c['id'])) {
                          _picked.remove(c['id']);
                        } else if (_picked.length >= 10) {
                          toast(context, '분야는 10개까지 고를 수 있어요.');
                        } else {
                          _picked.add('${c['id']}');
                        }
                      });
                    }),
                ]),
              ],
              // 앱 v14 선생님 가입: 레슨 대상 · 학력 · 경력 · 수상 · 소개는 '선생님 정보' 화면에서 쓴다(웹 가입 7단계와 같은 값)
              const SectionHeader('3. 레슨 대상 · 학력 · 경력 · 소개'),
              if (p == null)
                const Note('먼저 저장하면 레슨 대상 · 학력 · 경력 · 수상 · 소개를 쓸 수 있어요.', top: 0)
              else
                OutlinedButton(
                  onPressed: editable ? () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const ProfileV14Screen())) : null,
                  child: const Text('선생님 정보 쓰기'),
                ),
              const SectionHeader('4. 증빙 서류 · 소개 영상'),
              if (p == null)
                const Note('먼저 저장하면 학교 · 서류 · 영상을 올릴 수 있어요.', top: 0)
              else
                CredentialsEditor(editable: st != 'pending' && st != 'suspended'),
              if (referrer != null) ...[
                const SectionHeader('추천한 분'),
                Note('${referrer['displayName'] ?? '이름 없는 회원'} 님의 추천으로 가입했어요.', top: 0),
              ] else if (refEditable) ...[
                const SectionHeader('추천 코드 (선택)'),
                TextField(
                  controller: _ref,
                  maxLength: 16,
                  textCapitalization: TextCapitalization.characters,
                  decoration: const InputDecoration(hintText: '추천받은 코드가 있으면 적어 주세요'),
                ),
                const Note('추천한 분은 한 번 정하면 바꿀 수 없어요. 심사 신청 전까지만 넣을 수 있어요.', top: 0),
              ],
              const SizedBox(height: 24),
              if (editable) ...[
                BusyButton('저장하기', kind: BtnKind.secondary, onPressed: () async {
                  final first = _profile == null;
                  await _save();
                  if (!context.mounted) return;
                  toast(context, '저장했어요');
                  if (first) setState(() => _key++);
                }),
                const SizedBox(height: 8),
                BusyButton('심사 신청하기', onPressed: () async {
                  await _save();
                  await Api.submitExpertProfile();
                  await auth.refresh();
                  if (!context.mounted) return;
                  toast(context, '심사를 신청했어요');
                  setState(() => _key++);
                }),
                const Note('이름 · 분야 · 레슨 대상 · 레슨 방식이 있어야 신청돼요(레슨 대상 · 방식은 선생님 정보에서). 가격은 승인 뒤 선생님 모드 → 내 정보에서 정해요.'),
              ] else if (st == 'approved')
                FilledButton(
                  onPressed: () {
                    auth.setTeacherMode(true);
                    Navigator.of(context).popUntil((r) => r.isFirst);
                  },
                  child: const Text('선생님 모드로'),
                )
              else
                const Note('심사 중에는 고칠 수 없어요.'),
            ]),
          );
        },
      ),
    );
  }
}
