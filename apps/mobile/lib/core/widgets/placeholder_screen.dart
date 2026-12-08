import 'package:material_ui/material_ui.dart';

/// 아직 만들지 않은 화면. 제목과 이 화면이 쓸 API만 보여 준다.
class PlaceholderScreen extends StatelessWidget {
  const PlaceholderScreen({super.key, required this.title, this.apis = const []});

  final String title;
  final List<String> apis;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('준비 중인 화면이에요.'),
            if (apis.isNotEmpty) ...[
              const SizedBox(height: 8),
              Text('API: ${apis.join(', ')}', style: Theme.of(context).textTheme.bodySmall),
            ],
          ],
        ),
      ),
    );
  }
}
