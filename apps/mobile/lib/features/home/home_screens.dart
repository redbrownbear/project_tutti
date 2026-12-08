import 'package:material_ui/material_ui.dart';

import '../../app/routes.dart';

/// 홈 — 카테고리와 주요 화면으로 가는 길. 카테고리는 `GET /categories`로 채운다.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final links = <(String, String)>[
      ('전문가 찾기', Routes.experts),
      ('내 주문', Routes.orders),
      ('전문가 › 프로필', Routes.expertProfile),
      ('전문가 › 서비스', Routes.expertServices),
      ('전문가 › 받은 주문', Routes.expertOrders),
      ('전문가 › 정산', Routes.expertSettlements),
      ('내 정보', Routes.me),
    ];
    return Scaffold(
      appBar: AppBar(title: const Text('레슨노트')),
      body: ListView(
        children: [
          for (final (label, route) in links)
            ListTile(title: Text(label), onTap: () => Navigator.of(context).pushNamed(route)),
        ],
      ),
    );
  }
}
