import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../../core/util/youtube.dart';
import '../../core/i18n/i18n.dart';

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
        if (snap.hasError) return EmptyState(compact: true, title: tr('common.load_failed'), body: errorText(snap.error!));
        if (!snap.hasData) return const Padding(padding: EdgeInsets.all(20), child: Center(child: CircularProgressIndicator(strokeWidth: 2)));
        final c = snap.data!;
        final d = (c['details'] as Map?)?.cast<String, dynamic>() ?? const {};
        final schools = [for (final s in (c['schools'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
        final docs = (c['documents'] as List? ?? const []).cast<Map>();
        final media = (c['media'] as List? ?? const []).cast<Map>();
        final ed = widget.editable;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          KeyValues([
            (tr('app.credentials_editor.001'), tr('app.credentials_editor.002', {'d': d['birthYear'] ?? '-'})),
            (tr('filter.gender'), d['gender'] == 'female' ? tr('filter.female') : d['gender'] == 'male' ? tr('filter.male') : tr('credentials.033')),
            (tr('credentials.036'), professorType[d['professorType']] ?? tr('credentials.037')),
          ]),
          if (ed) Align(alignment: Alignment.centerLeft, child: BusyButton(tr('app.credentials_editor.003'), kind: BtnKind.small, onPressed: () => _details(d))),
          const SizedBox(height: 14),
          Text(tr('home.row_school'), style: TextStyle(fontWeight: FontWeight.w700)),
          if (schools.isEmpty) Note(tr('credentials.021')),
          for (var i = 0; i < schools.length; i++)
            _row('${schoolRelation[schools[i]['relation']] ?? ''} · ${schools[i]['name']}${schools[i]['detail'] != null ? ' (${schools[i]['detail']})' : ''}',
                ed ? () async {
                  final next = [...schools]..removeAt(i);
                  await Api.setExpertSchools(_schoolBody(next));
                  _reload(tr('credentials.057'));
                } : null),
          if (ed) Align(alignment: Alignment.centerLeft, child: BusyButton(tr('credentials.022'), kind: BtnKind.small, onPressed: () => _addSchool(schools))),
          const SizedBox(height: 14),
          Text(tr('app.credentials_editor.004'), style: TextStyle(fontWeight: FontWeight.w700)),
          Note(tr('app.credentials_editor.005'), top: 2),
          if (docs.isEmpty) Note(tr('credentials.025')),
          for (final x in docs)
            _row('${reviewState[x['status']]?.$1 ?? x['status']} · ${docKind[x['kind']] ?? ''} · ${x['title']}${x['reviewNote'] != null ? ' · ${x['reviewNote']}' : ''}',
                ed ? () async {
                  await Api.deleteExpertDocument('${x['id']}');
                  _reload(tr('lesson.deleted'));
                } : null),
          if (ed) Align(alignment: Alignment.centerLeft, child: BusyButton(tr('credentials.026'), kind: BtnKind.small, onPressed: _addDoc)),
          const SizedBox(height: 14),
          Text(tr('credentials.043'), style: TextStyle(fontWeight: FontWeight.w700)),
          Note(tr('credentials.044'), top: 2),
          if (media.isEmpty) Note(tr('credentials.028')),
          for (final m in media)
            _row('${reviewState[m['status']]?.$1 ?? m['status']} · ${m['title'] ?? m['url']}${m['reviewNote'] != null ? ' · ${m['reviewNote']}' : ''}',
                ed ? () async {
                  await Api.deleteExpertMedia('${m['id']}');
                  _reload(tr('lesson.deleted'));
                } : null),
          if (ed && media.length < 6) Align(alignment: Alignment.centerLeft, child: BusyButton(tr('credentials.029'), kind: BtnKind.small, onPressed: _addMedia)),
        ]);
      },
    );
  }

  Widget _row(String text, Future<void> Function()? onDelete) => Container(
        padding: const EdgeInsets.symmetric(vertical: 6),
        decoration: const BoxDecoration(border: Border(bottom: BorderSide(color: Palette.line2))),
        child: Row(children: [
          Expanded(child: Text(text, style: const TextStyle(fontSize: 13.5))),
          if (onDelete != null) BusyButton(tr('credentials.020'), kind: BtnKind.small, onPressed: onDelete),
        ]),
      );

  Future<void> _details(Json d) async {
    final v = await showFormSheet(context, title: tr('join.s_basic'), fields: [
      FieldSpec('birthYear', tr('credentials.031'), type: FieldType.number, value: d['birthYear']?.toString()),
      FieldSpec('gender', tr('filter.gender'), type: FieldType.select, options: [('', tr('credentials.033')), ('female', tr('filter.female')), ('male', tr('filter.male'))], value: '${d['gender'] ?? ''}'),
      FieldSpec('professorType', tr('credentials.036'), type: FieldType.select, options: [('', tr('credentials.037')), ...professorType.entries.map((e) => (e.key, e.value))], value: '${d['professorType'] ?? ''}'),
    ], ok: tr('common.save'));
    if (v == null) return;
    await Api.updateExpertDetails({
      'birthYear': intOf(v['birthYear']),
      'gender': v['gender']!.isEmpty ? null : v['gender'],
      'professorType': v['professorType']!.isEmpty ? null : v['professorType'],
    });
    _reload(tr('notes.saved'));
  }

  Future<void> _addSchool(List<Json> cur) async {
    if (_schools.isEmpty) {
      _schools = [for (final s in ((await Api.schools())['schools'] as List? ?? const [])) (s as Map).cast<String, dynamic>()];
    }
    if (_schools.isEmpty) throw ApiException(0, 'empty', tr('credentials.046'));
    if (!mounted) return;
    final v = await showFormSheet(context, title: tr('credentials.047'), fields: [
      FieldSpec('schoolId', tr('home.row_school'), type: FieldType.select, options: [for (final s in _schools) ('${s['id']}', '${s['name']}')]),
      FieldSpec('relation', tr('credentials.048'), type: FieldType.select, options: [for (final e in schoolRelation.entries) (e.key, e.value)]),
      FieldSpec('detail', tr('credentials.051'), hint: tr('credentials.052'), maxLength: 50),
    ], ok: tr('pro.064'));
    if (v == null) return;
    await Api.setExpertSchools([..._schoolBody(cur), {'schoolId': v['schoolId'], 'relation': v['relation'], if (v['detail']!.isNotEmpty) 'detail': v['detail']}]);
    _reload(tr('credentials.054'));
  }

  Future<void> _addDoc() async {
    final v = await showFormSheet(context,
        title: tr('app.credentials_editor.006'),
        body: tr('app.credentials_editor.007'),
        fields: [
          FieldSpec('kind', tr('notes.kind'), type: FieldType.select, options: [for (final e in docKind.entries) (e.key, e.value)]),
          FieldSpec('title', tr('credentials.061'), required: true, hint: tr('credentials.062'), maxLength: 100),
        ],
        ok: tr('submit.pick_file'));
    if (v == null) return;
    final f = await pickFromDevice(PickKind.score);
    if (f == null) return;
    final id = await uploadOne(f, purpose: 'verification');
    await Api.addExpertDocument({'kind': v['kind'], 'title': v['title'], 'fileId': id});
    _reload(tr('credentials.066'));
  }

  Future<void> _addMedia() async {
    final v = await showFormSheet(context, title: tr('credentials.069'), fields: [
      FieldSpec('url', tr('credentials.070'), required: true, hint: 'https://youtu.be/…'),
      FieldSpec('title', tr('credentials.071'), maxLength: 100),
    ], ok: tr('pro.064'));
    if (v == null) return;
    if (youtubeIdOf(v['url']) == null) throw ApiException(0, 'v', tr('app.credentials_editor.008'));
    await Api.addExpertMedia({'url': v['url'], if (v['title']!.isNotEmpty) 'title': v['title']});
    _reload(tr('credentials.073'));
  }
}
