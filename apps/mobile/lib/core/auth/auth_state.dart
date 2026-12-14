import 'dart:async';

import 'package:firebase_auth/firebase_auth.dart' as fb;
import 'package:material_ui/material_ui.dart';

import '../api/api.dart';
import 'firebase_boot.dart';
import '../i18n/i18n.dart';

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

  String get name => (displayName?.isNotEmpty ?? false) ? displayName! : (email ?? '');
}

/// 앱 전체 로그인 상태(웹 session.js와 같은 역할).
/// Firebase(카카오 · 네이버 커스텀 토큰, 심사용 이메일) 로그인 → 서버 `/auth/me` · `/experts/profile`로 내 정보를 받는다.
class AuthState extends ChangeNotifier {
  AuthUser? user;

  /// `GET /experts/profile`의 profile — 선생님 신청을 안 했으면 null
  Json? expert;
  bool teacherMode = false;

  /// 첫 로그인 상태 확인이 끝났는지(스플래시 · 인트로가 기다린다)
  bool ready = false;

  /// 방금 새로 가입했는지(로그인 화면이 '가입했어요' 안내를 띄운다)
  bool justJoined = false;

  StreamSubscription<fb.User?>? _sub;
  final _readyWaiters = <Completer<void>>[];

  bool get loggedIn => user != null;

  /// 승인된 선생님만 선생님 모드를 쓸 수 있다(서버가 준 상태만 본다).
  bool get isTeacher => expert?['status'] == 'approved';
  String? get expertStatus => expert?['status'] as String?;

  /// 앱 시작 때 한 번. Firebase가 없으면(설정 파일 없음) 로그아웃 상태로 둔다.
  void start() {
    if (!FirebaseBoot.ready) {
      _markReady();
      return;
    }
    _sub = fb.FirebaseAuth.instance.authStateChanges().listen((u) async {
      if (u == null) {
        setSession(null, null);
      } else {
        final first = !ready;
        await refresh();
        // 로그인된 채로 앱을 열면 승인된 선생님은 선생님 화면부터(2026-12-11 사용자 요청)
        if (first) landAfterLogin();
      }
      _markReady();
    });
  }

  Future<void> whenReady() {
    if (ready) return Future.value();
    final c = Completer<void>();
    _readyWaiters.add(c);
    return c.future;
  }

  void _markReady() {
    if (ready) return;
    ready = true;
    for (final c in _readyWaiters) {
      c.complete();
    }
    _readyWaiters.clear();
    notifyListeners();
  }

  Future<String?> idToken({bool forceRefresh = false}) async {
    if (!FirebaseBoot.ready) return null;
    return fb.FirebaseAuth.instance.currentUser?.getIdToken(forceRefresh);
  }

  /// 내 정보와 선생님 프로필을 다시 받는다(로그인 · 선생님 승인 · 프로필 수정 뒤).
  Future<void> refresh() async {
    if (FirebaseBoot.ready && fb.FirebaseAuth.instance.currentUser == null) {
      setSession(null, null);
      return;
    }
    final results = await Future.wait([
      Api.me().then<Json?>((v) => v).catchError((_) => null),
      Api.myExpertProfile().then<Json?>((r) => r['profile'] as Json?).catchError((_) => null),
    ]);
    final me = results[0];
    setSession(me == null ? null : AuthUser.fromJson(me), results[1]);
  }

  /// 화면 · 테스트에서 상태를 바꾸는 한 곳.
  void setSession(AuthUser? u, Json? expertProfile) {
    user = u;
    expert = u == null ? null : expertProfile;
    if (u == null || !isTeacher) teacherMode = false;
    notifyListeners();
  }

  /// 로그인 직후: 승인된 선생님이면 선생님 화면부터(웹 landingAfterLogin과 같은 규칙).
  void landAfterLogin() {
    teacherMode = isTeacher;
    notifyListeners();
  }

  void setTeacherMode(bool on) {
    teacherMode = on && isTeacher;
    notifyListeners();
  }

  /// 서버가 준 Firebase 커스텀 토큰으로 로그인(카카오 · 네이버).
  Future<void> signInWithCustomToken(String token, {bool isNew = false}) async {
    _requireFirebase();
    await fb.FirebaseAuth.instance.signInWithCustomToken(token);
    justJoined = isNew;
    await refresh();
    _markReady();
  }

  /// 심사 · 테스트용 이메일 계정(웹 /login/test와 같음). 서버 허용 목록에 있는 계정만 쓸 수 있다.
  Future<void> signInWithEmail(String email, String password) async {
    _requireFirebase();
    try {
      await fb.FirebaseAuth.instance.signInWithEmailAndPassword(email: email, password: password);
    } on fb.FirebaseAuthException {
      throw ApiException(401, 'auth', tr('login.wrong_pw'));
    }
    await refresh();
    _markReady();
  }

  /// 로그아웃 전에 이 기기 푸시 토큰을 서버에서 지운다(다음 사람에게 앞사람 알림이 가지 않게).
  Future<void> Function()? beforeLogout;

  Future<void> logout() async {
    await beforeLogout?.call().catchError((_) {});
    if (FirebaseBoot.ready) await fb.FirebaseAuth.instance.signOut();
    setSession(null, null);
  }

  /// 서버가 401을 두 번 돌려주면(토큰 만료 · 계정 정지) 로그아웃 상태로 돌린다.
  void onUnauthorized() {
    if (user != null) setSession(null, null);
  }

  void _requireFirebase() {
    if (!FirebaseBoot.ready) {
      throw ApiException(0, 'no_firebase', FirebaseBoot.message);
    }
  }

  @override
  void dispose() {
    _sub?.cancel();
    super.dispose();
  }
}

final auth = AuthState();
