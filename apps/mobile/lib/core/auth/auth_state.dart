import 'package:material_ui/material_ui.dart';

/// 로그인한 사용자. 역할은 서버 `GET /auth/me`가 돌려준 값만 쓴다.
class AuthUser {
  const AuthUser({required this.id, required this.roles, this.email, this.displayName});

  factory AuthUser.fromJson(Map<String, dynamic> j) => AuthUser(
        id: '${j['id']}',
        email: j['email'] as String?,
        displayName: j['displayName'] as String?,
        roles: [for (final r in (j['roles'] as List? ?? const [])) '$r'],
      );

  final String id;
  final String? email;
  final String? displayName;
  final List<String> roles;

  bool get isExpert => roles.contains('expert');
}

/// 앱 전체 로그인 상태. Firebase Auth(카카오 · 네이버 커스텀 토큰)를 붙이면 [idToken]을 채운다.
class AuthState extends ChangeNotifier {
  AuthUser? user;
  bool teacherMode = false;

  /// TODO: Firebase Auth 연결 후 `FirebaseAuth.instance.currentUser?.getIdToken(forceRefresh)`.
  Future<String?> idToken({bool forceRefresh = false}) async => null;

  void setUser(AuthUser? u) {
    user = u;
    if (u == null || !u.isExpert) teacherMode = false;
    notifyListeners();
  }

  void setTeacherMode(bool on) {
    teacherMode = on;
    notifyListeners();
  }
}

final auth = AuthState();
