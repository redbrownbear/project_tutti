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

/// 쪽 그림 격자. 잠긴 쪽은 '구매하면 열려요'
class NotePagesGrid extends StatelessWidget {
  const NotePagesGrid({super.key, required this.pages, this.onDelete});
  final List<Json> pages;
  final void Function(int pageNo)? onDelete;

  @override
  Widget build(BuildContext context) {
    if (pages.isEmpty) return const EmptyState(compact: true, title: '아직 쪽이 없어요');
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
              Text('${p['pageNo']}쪽${p['preview'] == true ? ' · 맛보기' : ''}', style: const TextStyle(fontSize: 12, color: Palette.mute)),
              const Spacer(),
              if (onDelete != null) GestureDetector(onTap: () => onDelete!((p['pageNo'] as num).toInt()), child: const Icon(Icons.close, size: 16, color: Palette.mute)),
            ]),
            const SizedBox(height: 4),
            Expanded(
              child: p['mediaId'] == null
                  ? Container(
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: Palette.soft, border: Border.all(color: Palette.line2)),
                      child: Text(p['locked'] == true ? '구매하면 열려요' : '열 수 없어요', style: const TextStyle(fontSize: 12, color: Palette.mute)),
                    )
                  : FutureBuilder<Json>(
                      future: Api.mediaAccess('${p['mediaId']}'),
                      builder: (context, snap) {
                        if (!snap.hasData) return Container(color: Palette.soft);
                        final url = '${snap.data!['url']}';
                        return GestureDetector(
                          onTap: () => push(context, ImageViewer(url: url, title: '${p['pageNo']}쪽')),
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
      appBar: AppBar(title: const Text('코멘트 노트')),
      body: AsyncView<Json>(
        key: ValueKey(_key),
        load: () async => ((await Api.note(widget.noteId))['note'] as Map).cast<String, dynamic>(),
        builder: (context, n, _) => ListView(padding: const EdgeInsets.fromLTRB(22, 4, 22, 40), children: [
          Headline('${n['title']}',
              lead: '${n['expertDisplayName'] ?? ''} 선생님 · ${n['composer'] != null ? '${n['composer']} · ' : ''}${(n['category'] as Map?)?['name'] ?? ''} · ${n['pageCount']}쪽'),
          if (n['description'] != null) SoftBox(child: Text('${n['description']}')),
          const SectionHeader('필기 악보'),
          if (!auth.loggedIn)
            EmptyState(compact: true, title: '로그인하면 맛보기 쪽을 볼 수 있어요', action: OutlinedButton(onPressed: () => push(context, const LoginScreen()).then((_) => setState(() => _key++)), child: const Text('로그인')))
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
                    const Note('내가 올린 노트예요.')
                  else if (owned)
                    const Note('구매한 노트예요. 모든 쪽을 볼 수 있어요.')
                  else ...[
                    const Note('디지털 노트라 결제하면 바로 볼 수 있어서 구매 뒤 환불이 어려워요. 복제 · 공유 · 재판매는 할 수 없어요.', top: 0),
                    const SizedBox(height: 10),
                    BusyButton('${won(n['priceKrw'] as num?)} 구매하기', onPressed: () async {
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
        appBar: AppBar(title: const Text('구매한 코멘트 노트')),
        body: AsyncView<Json>(
          load: Api.purchasedNotes,
          builder: (context, r, _) {
            final list = (r['notes'] as List? ?? const []).cast<Map>();
            if (list.isEmpty) return const EmptyState(title: '구매한 노트가 없어요', body: '선생님 프로필에서 코멘트 노트를 볼 수 있어요.');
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
    if (cats.isEmpty) throw ApiException(0, 'v', '프로필에 가르치는 분야가 없어요. 내 정보에서 먼저 분야를 정해 주세요.');
    final v = await showFormSheet(context, title: '코멘트 노트 등록', fields: [
      FieldSpec('categoryId', '분야', type: FieldType.select, options: [for (final c in cats) ('${c['id']}', '${c['name']}')]),
      const FieldSpec('title', '곡명', required: true, maxLength: 200),
      const FieldSpec('composer', '작곡가', maxLength: 200),
      const FieldSpec('priceKrw', '가격(원)', type: FieldType.number, required: true, help: '가격 범위는 서버 정책을 따라요'),
      const FieldSpec('description', '소개', type: FieldType.textarea, maxLength: 2000),
    ], ok: '등록');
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
        appBar: AppBar(title: const Text('내 코멘트 노트'), actions: [TextButton(onPressed: () => runAction(context, _create), child: const Text('+ 등록'))]),
        body: AsyncView<Json>(
          key: ValueKey(_key),
          load: Api.myNotes,
          builder: (context, r, _) {
            final list = (r['notes'] as List? ?? const []).cast<Map>();
            if (list.isEmpty) return const EmptyState(title: '등록한 노트가 없어요', body: '필기한 악보를 곡 단위로 판매할 수 있어요.');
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
      appBar: AppBar(title: const Text('코멘트 노트')),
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
            Headline('${n['title']}', lead: '${n['composer'] != null ? '${n['composer']} · ' : ''}${won(n['priceKrw'] as num?)} · ${n['pageCount'] ?? pages.length}쪽'),
            if (st == 'rejected' && n['reviewNote'] != null) LineCard(highlight: true, child: Text('반려 사유\n${n['reviewNote']}')),
            const SectionHeader('쪽 이미지'),
            if (editable)
              Align(
                alignment: Alignment.centerLeft,
                child: BusyButton('쪽 이미지 올리기', kind: BtnKind.small, icon: Icons.add_photo_alternate_outlined, onPressed: () async {
                  final f = await pickFromDevice(PickKind.image);
                  if (f == null) return;
                  final next = pages.fold<int>(0, (m, p) => (p['pageNo'] as num).toInt() > m ? (p['pageNo'] as num).toInt() : m) + 1;
                  final id = await uploadOne(f, purpose: 'note_page');
                  await Api.setNotePage(widget.noteId, next, id);
                  _reload('$next쪽을 올렸어요');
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
            const SectionHeader('맛보기 · 저작권'),
            Note('맛보기 쪽: ${(n['previewPages'] as List? ?? const []).join(', ')}', top: 0),
            if (editable)
              Align(
                alignment: Alignment.centerLeft,
                child: BusyButton('맛보기 · 저작권 확인 수정', kind: BtnKind.small, onPressed: () async {
                  final v = await showFormSheet(context, title: '맛보기 · 저작권', fields: [
                    FieldSpec('pv', '맛보기 쪽(쉼표로 구분)', value: (n['previewPages'] as List? ?? const []).join(', ')),
                    FieldSpec('cr', '저작권', type: FieldType.select, options: const [('1', '저작권 문제가 없음을 확인했어요'), ('0', '아직 확인하지 않았어요')], value: n['copyrightConfirmed'] == true ? '1' : '0'),
                  ], ok: '저장');
                  if (v == null) return;
                  final pv = {for (final x in v['pv']!.split(',')) ?int.tryParse(x.trim())}.where((x) => x > 0).toList();
                  await Api.updateNote(widget.noteId, {'previewPages': pv, 'copyrightConfirmed': v['cr'] == '1'});
                  _reload('저장했어요');
                }),
              ),
            const SizedBox(height: 24),
            if (st == 'draft' || st == 'rejected') BusyButton('검수 요청', onPressed: () async {
              await Api.noteStep(widget.noteId, 'submit');
              _reload('검수를 요청했어요');
            }),
            if (st == 'on_sale') BusyButton('판매 멈춤', kind: BtnKind.secondary, onPressed: () async {
              await Api.noteStep(widget.noteId, 'pause');
              _reload('판매를 멈췄어요');
            }),
            if (st == 'paused') BusyButton('판매 다시 시작', onPressed: () async {
              await Api.noteStep(widget.noteId, 'resume');
              _reload('다시 판매해요');
            }),
            if (st == 'pending') const Note('운영팀이 검수하고 있어요.'),
          ]);
        },
      ),
    );
  }
}
