import 'package:material_ui/material_ui.dart';

import '../../app/theme.dart';
import '../i18n/i18n.dart';

enum FieldType { text, textarea, number, select, email, phone, password }

class FieldSpec {
  const FieldSpec(this.key, this.label,
      {this.type = FieldType.text, this.required = false, this.value, this.options = const [], this.hint, this.maxLength, this.help});

  final String key;
  final String label;
  final FieldType type;
  final bool required;
  final String? value;

  /// select: (값, 보이는 글자)
  final List<(String, String)> options;
  final String? hint;
  final int? maxLength;
  final String? help;
}

/// 입력 몇 칸짜리 바텀시트(웹 confirmDialog fields와 같은 역할). 확인하면 key → 입력값(앞뒤 공백 제거), 닫으면 null.
Future<Map<String, String>?> showFormSheet(
  BuildContext context, {
  required String title,
  String? body,
  required List<FieldSpec> fields,
  String? ok,
  bool danger = false,
}) {
  return showModalBottomSheet<Map<String, String>>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (c) => _FormSheet(title: title, body: body, fields: fields, ok: ok ?? tr('common.ok'), danger: danger),
  );
}

class _FormSheet extends StatefulWidget {
  const _FormSheet({required this.title, this.body, required this.fields, required this.ok, required this.danger});

  final String title;
  final String? body;
  final List<FieldSpec> fields;
  final String ok;
  final bool danger;

  @override
  State<_FormSheet> createState() => _FormSheetState();
}

class _FormSheetState extends State<_FormSheet> {
  final _form = GlobalKey<FormState>();
  late final Map<String, TextEditingController> _text = {
    for (final f in widget.fields)
      if (f.type != FieldType.select) f.key: TextEditingController(text: f.value ?? ''),
  };
  late final Map<String, String> _select = {
    for (final f in widget.fields)
      if (f.type == FieldType.select) f.key: f.value ?? (f.options.isEmpty ? '' : f.options.first.$1),
  };

  @override
  void dispose() {
    for (final c in _text.values) {
      c.dispose();
    }
    super.dispose();
  }

  void _submit() {
    if (!(_form.currentState?.validate() ?? false)) return;
    Navigator.pop(context, {
      for (final e in _text.entries) e.key: e.value.text.trim(),
      ..._select,
    });
  }

  Widget _field(FieldSpec f) {
    if (f.type == FieldType.select) {
      return DropdownButtonFormField<String>(
        initialValue: _select[f.key]!.isEmpty ? null : _select[f.key],
        isExpanded: true,
        decoration: InputDecoration(labelText: f.label, helperText: f.help),
        items: [for (final o in f.options) DropdownMenuItem(value: o.$1, child: Text(o.$2, overflow: TextOverflow.ellipsis))],
        onChanged: (v) => setState(() => _select[f.key] = v ?? ''),
      );
    }
    return TextFormField(
      controller: _text[f.key],
      maxLines: f.type == FieldType.textarea ? 4 : 1,
      minLines: f.type == FieldType.textarea ? 3 : 1,
      maxLength: f.maxLength,
      obscureText: f.type == FieldType.password,
      keyboardType: switch (f.type) {
        FieldType.number => TextInputType.number,
        FieldType.email => TextInputType.emailAddress,
        FieldType.phone => TextInputType.phone,
        FieldType.textarea => TextInputType.multiline,
        _ => TextInputType.text,
      },
      decoration: InputDecoration(labelText: f.label, hintText: f.hint, helperText: f.help, helperMaxLines: 3, alignLabelWithHint: true),
      validator: (v) {
        final s = (v ?? '').trim();
        if (f.required && s.isEmpty) return tr('app.form_sheet.001', {'label': f.label});
        if (f.type == FieldType.number && s.isNotEmpty && int.tryParse(s.replaceAll(',', '')) == null) return tr('app.form_sheet.002');
        return null;
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(22, 0, 22, 22),
        child: Form(
          key: _form,
          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Text(widget.title, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
            if (widget.body != null) ...[
              const SizedBox(height: 8),
              Text(widget.body!, style: const TextStyle(fontSize: 13.5, height: 1.6, color: Palette.sub)),
            ],
            for (final f in widget.fields) ...[const SizedBox(height: 14), _field(f)],
            const SizedBox(height: 20),
            FilledButton(
              onPressed: _submit,
              style: widget.danger ? FilledButton.styleFrom(backgroundColor: Palette.orange) : null,
              child: Text(widget.ok),
            ),
          ]),
        ),
      ),
    );
  }
}

/// 숫자 칸 값 → int(비었으면 null)
int? intOf(String? s) => s == null || s.isEmpty ? null : int.tryParse(s.replaceAll(',', ''));
