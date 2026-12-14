import 'package:material_ui/material_ui.dart';

import '../../app/nav.dart';
import '../../app/theme.dart';
import '../../core/api/api.dart';
import '../../core/auth/auth_state.dart';
import '../../core/pay/toss_pay.dart';
import '../../core/ui/form_sheet.dart';
import '../../core/ui/widgets.dart';
import '../../core/upload/uploader.dart';
import '../../core/util/labels.dart';
import '../login/login_screen.dart';
import '../orders/result_screen.dart';
import '../../core/i18n/i18n.dart';

/// 쪽 그림 격자. 잠긴 쪽은 '구매하면 열려요'
class NotePagesGrid extends StatelessWidget {
  const NotePagesGrid({super.key, required this.pages, this.onDelete});
  final List<Json> pages;
  final void Function(int pageNo)? onDelete;

  @override
  Widget build(BuildContext context) {
    if (pages.isEmpty) return EmptyState(compact: true, title: tr('notes.no_pages'));
    return GridView.count(
      crossAxisCount: 2,
      shrinkWrap: true,
      physics: const NeverScrollableScrollPhysics(),
      mainAxisSpacing: 12,
      crossAxisSpacing: 12,
      childAspectRatio: .66,
      children: [
        for (final p in pages)
          Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Text(tr('app.note.002', {'p': p['pageNo'], 'p2': p['preview'] == true ? tr('app.note.001') : ''}), style: const TextStyle(fontSize: 12, color: Palette.mute)),
              const Spacer(),
              if (onDelete != null) GestureDetector(onTap: () => onDelete!((p['pageNo'] as num).toInt()), child: const Icon(Icons.close, size: 16, color: Palette.mute)),
            ]),
            const SizedBox(height: 4),
            Expanded(
              child: p['mediaId'] == null
                  ? Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: Palette.soft, border: Border.all(color: Palette.line2)),
                      child: Text(p['locked'] == true ? tr('notes.unlock_on_buy') : tr('notes.cannot_open'), style: const TextStyle(fontSize: 12, color: Palette.mute)),
                    )
                  : FutureBuilder<Json>(
                      future: Api.mediaAccess('${p['mediaId']}'),
                      builder: (context, snap) {
                        if (!snap.hasData) return Container(color: Palette.soft);
                        final url = '${snap.data!['url']}';
                        return GestureDetector(
                          onTap: () => push(context, ImageViewer(url: url, title: tr('app.note.003', {'p': p['pageNo']}))),
                          child: Container(
                            decoration: BoxDecoration(border: Border.all(color: Palette.line2)),
                            child: Image.network(url, fit: BoxFit.cover, width: double.infinity),
                          ),
                        );
                      },
                    ),
            ),
          ]),
      ],
    );
  }
}

/// 수강생: 코멘트 노트 상세 · 구매
class NoteScreen extends StatefulWidget {
  const NoteScreen({super.key, required this.noteId});
  final String noteId;

  @override
  State<NoteScreen> createState() => _NoteScreenState();
}

class _NoteScreenState extends State<NoteScreen> {
  int _key = 0;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('orders.046'))),
      body: AsyncView<Json>(
        key: ValueKey(_key),
        load: () async => ((await Api.note(widget.noteId))['note'] as Map).cast<String, dynamic>(),
        builder: (context, n, _) => ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
          Headline('${n['title']}',
              lead: tr('app.note.004', {'n': n['expertDisplayName'] ?? '', 'composer': n['composer'] != null ? '${n['composer']} · ' : '', 'Map': trData((n['category'] as Map?)?['name']), 'n2': n['pageCount']})),
          if (n['description'] != null) SoftBox(child: Text('${n['description']}')),
          SectionHeader(tr('notes.annotated_score')),
          if (!auth.loggedIn)
            EmptyState(compact: true, title: tr('notes.login_preview'), action: OutlinedButton(onPressed: () => push(context, const LoginScreen()).then((_) => setState(() => _key++)), child: Text(tr('header.login'))))
          else
            AsyncView<Json>(
              compact: true,
              load: () => Api.notePages(widget.noteId),
              builder: (context, r, _) {
                final pages = [for (final p in (r['pages'] as List? ?? const [])) (p as Map).cast<String, dynamic>()];
                final owned = pages.isNotEmpty && pages.every((p) => p['locked'] != true);
                return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                  NotePagesGrid(pages: pages),
                  const SizedBox(height: 20),
                  if (n['expertId'] == auth.user?.id)
                    Note(tr('app.note.005'))
                  else if (owned)
                    Note(tr('notes.purchased'))
                  else ...[
                    Note(tr('app.note.006'), top: 0),
                    const SizedBox(height: 10),
                    BusyButton(tr('app.note.007', {'num': won(n['priceKrw'] as num?)}), onPressed: () async {
                      final r = await Api.purchaseNote(widget.noteId);
                      if (!context.mounted) return;
                      final pay = await startPayment(context, '${(r['order'] as Map)['id']}');
                      if (pay != null && context.mounted) toast(context, pay.message);
                      setState(() => _key++);
                    }),
                  ],
                ]);
              },
            ),
        ]),
      ),
    );
  }
}

class PurchasedNotesScreen extends StatelessWidget {
  const PurchasedNotesScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('app.note.008'))),
        body: AsyncView<Json>(
          load: Api.purchasedNotes,
          builder: (context, r, _) {
            final list = (r['notes'] as List? ?? const []).cast<Map>();
            if (list.isEmpty) return EmptyState(title: tr('app.note.009'), body: tr('app.note.010'));
            return ListView(padding: const EdgeInsets.symmetric(horizontal: 22), children: [
              for (final n in list)
                LineCard(
                  onTap: () => push(context, NoteScreen(noteId: '${n['id']}')),
                  child: Text('${n['title']}${n['composer'] != null ? ' · ${n['composer']}' : ''}', style: const TextStyle(fontWeight: FontWeight.w600)),
                ),
            ]);
          },
        ),
      );
}

/// 선생님: 내 코멘트 노트 목록 · 새 노트
class ProNotesScreen extends StatefulWidget {
  const ProNotesScreen({super.key});

  @override
  State<ProNotesScreen> createState() => _ProNotesScreenState();
}

class _ProNotesScreenState extends State<ProNotesScreen> {
  int _key = 0;

  Future<void> _create() async {
    final cats = [for (final c in (auth.expert?['categories'] as List? ?? const [])) (c as Map).cast<String, dynamic>()];
    if (cats.isEmpty) throw ApiException(0, 'v', tr('app.note.011'));
    final v = await showFormSheet(context, title: tr('app.note.012'), fields: [
      FieldSpec('categoryId', tr('home.field'), type: FieldType.select, options: [for (final c in cats) ('${c['id']}', trData(c['name']))]),
      FieldSpec('title', tr('submit.piece'), required: true, maxLength: 200),
      FieldSpec('composer', tr('notes.composer'), maxLength: 200),
      FieldSpec('priceKrw', tr('app.note.013'), type: FieldType.number, required: true, help: tr('app.note.014')),
      FieldSpec('description', tr('notes.about'), type: FieldType.textarea, maxLength: 2000),
    ], ok: tr('pro.156'));
    if (v == null) return;
    final r = await Api.createNote({
      'categoryId': v['categoryId'],
      'title': v['title'],
      if (v['composer']!.isNotEmpty) 'composer': v['composer'],
      'priceKrw': intOf(v['priceKrw']),
      if (v['description']!.isNotEmpty) 'description': v['description'],
    });
    if (!mounted) return;
    await push(context, ProNoteScreen(noteId: '${(r['note'] as Map)['id']}'));
    setState(() => _key++);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('app.note.015')), actions: [TextButton(onPressed: () => runAction(context, _create), child: Text(tr('app.note.016')))]),
        body: AsyncView<Json>(
          key: ValueKey(_key),
          load: Api.myNotes,
          builder: (context, r, _) {
            final list = (r['notes'] as List? ?? const []).cast<Map>();
            if (list.isEmpty) return EmptyState(title: tr('app.note.017'), body: tr('app.note.018'));
            return ListView(padding: const EdgeInsets.symmetric(horizontal: 22), children: [
              for (final n in list)
                LineCard(
                  onTap: () async {
                    await push(context, ProNoteScreen(noteId: '${n['id']}'));
                    setState(() => _key++);
                  },
                  child: Row(children: [
                    Badge2(noteStatus[n['status']]?.$1 ?? '${n['status']}', tone: noteStatus[n['status']]?.$2 ?? Tone.mute),
                    const SizedBox(width: 10),
                    Expanded(child: Text('${n['title']}', style: const TextStyle(fontWeight: FontWeight.w600))),
                    Text(won(n['priceKrw'] as num?)),
                  ]),
                ),
            ]);
          },
        ),
      );
}

/// 선생님: 노트 한 개 — 쪽 올리기 · 맛보기 · 검수 요청 · 판매 멈춤
class ProNoteScreen extends StatefulWidget {
  const ProNoteScreen({super.key, required this.noteId});
  final String noteId;

  @override
  State<ProNoteScreen> createState() => _ProNoteScreenState();
}

class _ProNoteScreenState extends State<ProNoteScreen> {
  int _key = 0;
  void _reload([String? msg]) {
    if (msg != null) toast(context, msg);
    setState(() => _key++);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('orders.046'))),
      body: AsyncView<Json>(
        key: ValueKey(_key),
        load: () => Api.notePages(widget.noteId),
        builder: (context, r, _) {
          final n = (r['note'] as Map).cast<String, dynamic>();
          final pages = [for (final p in (r['pages'] as List? ?? const [])) (p as Map).cast<String, dynamic>()];
          final st = '${n['status']}';
          final editable = ['draft', 'rejected', 'paused', 'on_sale'].contains(st);
          return ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
            Align(alignment: Alignment.centerLeft, child: Badge2(noteStatus[st]?.$1 ?? st, tone: noteStatus[st]?.$2 ?? Tone.mute)),
            const SizedBox(height: 8),
            Headline('${n['title']}', lead: tr('app.note.019', {'composer': n['composer'] != null ? '${n['composer']} · ' : '', 'num': won(n['priceKrw'] as num?), 'pages': n['pageCount'] ?? pages.length})),
            if (st == 'rejected' && n['reviewNote'] != null) LineCard(highlight: true, child: Text(tr('app.note.020', {'n': n['reviewNote']}))),
            SectionHeader(tr('notes.page_images')),
            if (editable)
              Align(
                alignment: Alignment.centerLeft,
                child: BusyButton(tr('notes.upload_pages'), kind: BtnKind.small, icon: Icons.add_photo_alternate_outlined, onPressed: () async {
                  final f = await pickFromDevice(PickKind.image);
                  if (f == null) return;
                  final next = pages.fold<int>(0, (m, p) => (p['pageNo'] as num).toInt() > m ? (p['pageNo'] as num).toInt() : m) + 1;
                  final id = await uploadOne(f, purpose: 'note_page');
                  await Api.setNotePage(widget.noteId, next, id);
                  _reload(tr('app.note.021', {'next': next}));
                }),
              ),
            const SizedBox(height: 10),
            NotePagesGrid(
              pages: pages,
              onDelete: editable ? (no) => runAction(context, () async {
                    await Api.deleteNotePage(widget.noteId, no);
                    _reload();
                  }) : null,
            ),
            SectionHeader(tr('app.note.022')),
            Note(tr('app.note.023', {'const': (n['previewPages'] as List? ?? const []).join(', ')}), top: 0),
            if (editable)
              Align(
                alignment: Alignment.centerLeft,
                child: BusyButton(tr('app.note.024'), kind: BtnKind.small, onPressed: () async {
                  final v = await showFormSheet(context, title: tr('app.note.022'), fields: [
                    FieldSpec('pv', tr('notes.preview_pages'), value: (n['previewPages'] as List? ?? const []).join(', ')),
                    FieldSpec('cr', tr('app.note.025'), type: FieldType.select, options: [('1', tr('app.note.026')), ('0', tr('app.note.027'))], value: n['copyrightConfirmed'] == true ? '1' : '0'),
                  ], ok: tr('common.save'));
                  if (v == null) return;
                  final pv = {for (final x in v['pv']!.split(',')) ?int.tryParse(x.trim())}.where((x) => x > 0).toList();
                  await Api.updateNote(widget.noteId, {'previewPages': pv, 'copyrightConfirmed': v['cr'] == '1'});
                  _reload(tr('notes.saved'));
                }),
              ),
            const SizedBox(height: 24),
            if (st == 'draft' || st == 'rejected') BusyButton(tr('notes.request_review'), onPressed: () async {
              await Api.noteStep(widget.noteId, 'submit');
              _reload(tr('notes.review_requested'));
            }),
            if (st == 'on_sale') BusyButton(tr('note_status.paused'), kind: BtnKind.secondary, onPressed: () async {
              await Api.noteStep(widget.noteId, 'pause');
              _reload(tr('notes.paused_done'));
            }),
            if (st == 'paused') BusyButton(tr('notes.resume'), onPressed: () async {
              await Api.noteStep(widget.noteId, 'resume');
              _reload(tr('notes.resumed'));
            }),
            if (st == 'pending') Note(tr('notes.reviewing')),
          ]);
        },
      ),
    );
  }
}
