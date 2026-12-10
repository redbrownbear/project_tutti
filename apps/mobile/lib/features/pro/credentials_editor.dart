import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../../core/util/youtube.dart';

/// 선생님 경력 편집(선생님 가입 · 내 정보 공용): 출생연도 · 성별 · 교수 형태 · 학교 · 인증 서류 · 소개 영상.
class CredentialsEditor extends StatefulWidget {
  const CredentialsEditor({super.key, this.editable = true});
  final bool editable;

  @override
  State<CredentialsEditor> createState() => _CredentialsEditorState();
}

class _CredentialsEditorState extends State<CredentialsEditor> {
  late Future<Json> _f = Api.expertDocuments();
  List<Json> _schools = [];

  void _reload([String? msg]) {
    if (msg != null) toast(context, msg);
    setState(() => _f = Api.expertDocuments());
  }

  List<Json> _schoolBody(List<Json> list) =>
      [for (final s in list) {'schoolId': s['schoolId'], 'relation': s['relation'], if (s['detail'] != null) 'detail': s['detail']}];

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<Json>(
      future: _f,
      builder: (context, snap) {
        if (snap.hasError) return EmptyState(compact: true, title: '불러오지 못했어요', body: errorText(snap.error!));
        if (!snap.hasData) return const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator(strokeWidth: 2)));
        final c = snap.data!;
        final d = (c['details'] as Map?)?.cast<String, dynamic>() ?? const {};
        final schools = [for (final s in (c['schools'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
        final docs = (c['documents'] as List? ?? const []).cast<Map>();
        final media = (c['media'] as List? ?? const []).cast<Map>();
        final ed = widget.editable;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          KeyValues([
            ('출생연도', '${d['birthYear'] ?? '-'} (나이대만 공개)'),
            ('성별', d['gender'] == 'female' ? '여성' : d['gender'] == 'male' ? '남성' : '공개 안 함'),
            ('교수 형태', professorType[d['professorType']] ?? '해당 없음'),
          ]),
          if (ed) Align(alignment: Alignment.centerLeft, child: BusyButton('기본 정보 수정', kind: BtnKind.small, onPressed: () => _details(d))),
          const SizedBox(height: 14),
          const Text('학교', style: TextStyle(fontWeight: FontWeight.w700)),
          if (schools.isEmpty) const Note('등록한 학교가 없어요.'),
          for (var i = 0; i < schools.length; i++)
            _row('${schoolRelation[schools[i]['relation']] ?? ''} · ${schools[i]['name']}${schools[i]['detail'] != null ? ' (${schools[i]['detail']})' : ''}',
                ed ? () async {
                  final next = [...schools]..removeAt(i);
                  await Api.setExpertSchools(_schoolBody(next));
                  _reload('뺐어요');
                } : null),
          if (ed) Align(alignment: Alignment.centerLeft, child: BusyButton('+ 학교 추가', kind: BtnKind.small, onPressed: () => _addSchool(schools))),
          const SizedBox(height: 14),
          const Text('인증 서류', style: TextStyle(fontWeight: FontWeight.w700)),
          const Note('운영팀이 확인한 항목만 프로필에 "경력 확인됨"으로 보여요. 서류 원본은 공개되지 않아요.', top: 2),
          if (docs.isEmpty) const Note('올린 서류가 없어요.'),
          for (final x in docs)
            _row('${reviewState[x['status']]?.$1 ?? x['status']} · ${docKind[x['kind']] ?? ''} · ${x['title']}${x['reviewNote'] != null ? ' · ${x['reviewNote']}' : ''}',
                ed ? () async {
                  await Api.deleteExpertDocument('${x['id']}');
                  _reload('지웠어요');
                } : null),
          if (ed) Align(alignment: Alignment.centerLeft, child: BusyButton('+ 서류 올리기', kind: BtnKind.small, onPressed: _addDoc)),
          const SizedBox(height: 14),
          const Text('소개 영상', style: TextStyle(fontWeight: FontWeight.w700)),
          const Note('유튜브 링크, 최대 6개. 운영팀 확인 뒤 공개돼요.', top: 2),
          if (media.isEmpty) const Note('올린 영상이 없어요.'),
          for (final m in media)
            _row('${reviewState[m['status']]?.$1 ?? m['status']} · ${m['title'] ?? m['url']}${m['reviewNote'] != null ? ' · ${m['reviewNote']}' : ''}',
                ed ? () async {
                  await Api.deleteExpertMedia('${m['id']}');
                  _reload('지웠어요');
                } : null),
          if (ed && media.length < 6) Align(alignment: Alignment.centerLeft, child: BusyButton('+ 영상 링크 추가', kind: BtnKind.small, onPressed: _addMedia)),
        ]);
      },
    );
  }

  Widget _row(String text, Future<void> Function()? onDelete) => Container(
        padding: const EdgeInsets.symmetric(vertical: 6),
        decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
        child: Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 13.5))),
          if (onDelete != null) BusyButton('빼기', kind: BtnKind.small, onPressed: onDelete),
        ]),
      );

  Future<void> _details(Json d) async {
    final v = await showFormSheet(context, title: '기본 정보', fields: [
      FieldSpec('birthYear', '출생연도(나이대만 공개)', type: FieldType.number, value: d['birthYear']?.toString()),
      FieldSpec('gender', '성별', type: FieldType.select, options: const [('', '공개 안 함'), ('female', '여성'), ('male', '남성')], value: '${d['gender'] ?? ''}'),
      FieldSpec('professorType', '교수 형태', type: FieldType.select, options: [('', '해당 없음'), ...professorType.entries.map((e) => (e.key, e.value))], value: '${d['professorType'] ?? ''}'),
    ], ok: '저장');
    if (v == null) return;
    await Api.updateExpertDetails({
      'birthYear': intOf(v['birthYear']),
      'gender': v['gender']!.isEmpty ? null : v['gender'],
      'professorType': v['professorType']!.isEmpty ? null : v['professorType'],
    });
    _reload('저장했어요');
  }

  Future<void> _addSchool(List<Json> cur) async {
    if (_schools.isEmpty) {
      _schools = [for (final s in ((await Api.schools())['schools'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
    }
    if (_schools.isEmpty) throw ApiException(0, 'empty', '등록된 학교가 아직 없어요. 고객센터로 학교 추가를 요청해 주세요.');
    if (!mounted) return;
    final v = await showFormSheet(context, title: '학교 추가', fields: [
      FieldSpec('schoolId', '학교', type: FieldType.select, options: [for (final s in _schools) ('${s['id']}', '${s['name']}')]),
      FieldSpec('relation', '관계', type: FieldType.select, options: [for (final e in schoolRelation.entries) (e.key, e.value)]),
      const FieldSpec('detail', '학위 · 직위(선택)', hint: '예: 석사, 강사', maxLength: 50),
    ], ok: '추가');
    if (v == null) return;
    await Api.setExpertSchools([..._schoolBody(cur), {'schoolId': v['schoolId'], 'relation': v['relation'], if (v['detail']!.isNotEmpty) 'detail': v['detail']}]);
    _reload('학교를 추가했어요');
  }

  Future<void> _addDoc() async {
    final v = await showFormSheet(context,
        title: '인증 서류 올리기',
        body: '졸업 · 재직 증명서, 입상 증빙 등을 이미지나 PDF로 올려 주세요. 다음 단계에서 파일을 골라요.',
        fields: [
          FieldSpec('kind', '종류', type: FieldType.select, options: [for (final e in docKind.entries) (e.key, e.value)]),
          const FieldSpec('title', '프로필에 보일 내용', required: true, hint: '예: 서울대 음대 피아노과 졸업', maxLength: 100),
        ],
        ok: '파일 고르기');
    if (v == null) return;
    final f = await pickFromDevice(PickKind.score);
    if (f == null) return;
    final id = await uploadOne(f, purpose: 'verification');
    await Api.addExpertDocument({'kind': v['kind'], 'title': v['title'], 'fileId': id});
    _reload('서류를 올렸어요. 운영팀이 확인하면 알려 드려요');
  }

  Future<void> _addMedia() async {
    final v = await showFormSheet(context, title: '소개 영상 추가', fields: const [
      FieldSpec('url', '유튜브 주소', required: true, hint: 'https://youtu.be/…'),
      FieldSpec('title', '제목(선택)', maxLength: 100),
    ], ok: '추가');
    if (v == null) return;
    if (youtubeIdOf(v['url']) == null) throw ApiException(0, 'v', '유튜브 영상 주소만 넣을 수 있어요.');
    await Api.addExpertMedia({'url': v['url'], if (v['title']!.isNotEmpty) 'title': v['title']});
    _reload('영상을 올렸어요. 운영팀이 확인하면 공개돼요');
  }
}
