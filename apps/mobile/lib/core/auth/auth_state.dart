/// 로그인한 사용자. 역할은 서버 `GET /auth/me`가 돌려준 값만 쓴다.
class AuthUser {
  const AuthUser({required this.id, required this.roles, this.email, this.displayName});

  final String id;
  final String? email;
  final String? displayName;
  final List<String> roles;

  bool get isExpert => roles.contains('expert');
}
