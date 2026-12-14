import 'dart:async';
import 'dart:io';

import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:material_ui/material_ui.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../api/api.dart';
import '../auth/firebase_boot.dart';
import '../i18n/i18n.dart';

/// 앱 푸시(FCM). 이 기기 토큰을 서버(`POST /me/push-tokens`, 웹 push.js와 같은 API)에 등록해 두면
/// 서버 예약 작업이 알림함의 알림을 푸시로 보낸다. 권한은 사용자가 '푸시 알림 받기'를 켤 때만 묻는다.
abstract final class Push {
  static const _storeKey = 'lessonlink.pushToken';
  static StreamSubscription<String>? _refresh;

  /// 알림을 누르거나 앱 안에서 받았을 때 — 링크(`/orders/..`)로 이동은 앱이 정한다.
  static void Function(String? link)? onOpen;
  static void Function(String title, String? body, String? link)? onForeground;

  static bool get supported => FirebaseBoot.ready && (Platform.isAndroid || Platform.isIOS);
  static String get _platform => Platform.isIOS ? 'ios' : 'android';

  /// 앱 시작 때 한 번: 앱이 꺼져 있을 때 누른 알림 · 앱 안에서 받은 알림 처리.
  static Future<void> listen() async {
    if (!supported) return;
    final m = FirebaseMessaging.instance;
    FirebaseMessaging.onMessage.listen((msg) {
      final n = msg.notification;
      onForeground?.call(n?.title ?? tr('app.push.001'), n?.body, msg.data['link'] as String?);
    });
    FirebaseMessaging.onMessageOpenedApp.listen((msg) => onOpen?.call(msg.data['link'] as String?));
    final first = await m.getInitialMessage();
    if (first != null) onOpen?.call(first.data['link'] as String?);
  }

  /// 지금 권한 상태: granted | denied | default | unsupported
  static Future<String> permission() async {
    if (!supported) return 'unsupported';
    final s = await FirebaseMessaging.instance.getNotificationSettings();
    return switch (s.authorizationStatus) {
      AuthorizationStatus.authorized || AuthorizationStatus.provisional => 'granted',
      AuthorizationStatus.denied => 'denied',
      _ => 'default',
    };
  }

  /// 푸시를 켠다. ask가 true면(사용자가 버튼을 눌렀을 때만) 권한을 묻는다.
  static Future<String> enable({bool ask = false}) async {
    if (!supported) return 'unsupported';
    final m = FirebaseMessaging.instance;
    var p = await permission();
    if (p != 'granted' && ask) {
      final s = await m.requestPermission();
      p = s.authorizationStatus == AuthorizationStatus.authorized || s.authorizationStatus == AuthorizationStatus.provisional ? 'granted' : 'denied';
    }
    if (p != 'granted') return p;
    if (Platform.isIOS && await m.getAPNSToken() == null) {
      // APNs 토큰이 아직 없으면 잠깐 기다린다(첫 실행)
      await Future<void>.delayed(const Duration(seconds: 2));
    }
    // 서버(웹과 같은 /me/push-tokens)는 FCM 등록 토큰으로 보낸다. 새 register()/onRegistered는 FID(직접 전송용)를 주므로
    // 서버가 그 방식을 지원할 때까지 토큰 API를 그대로 쓴다.
    // ignore: deprecated_member_use
    final token = await m.getToken();
    if (token == null) return 'default';
    await Api.registerPushToken(token, _platform);
    (await SharedPreferences.getInstance()).setString(_storeKey, token);
    // ignore: deprecated_member_use
    _refresh ??= m.onTokenRefresh.listen((t) async {
      await Api.registerPushToken(t, _platform).catchError((_) => <String, dynamic>{});
      (await SharedPreferences.getInstance()).setString(_storeKey, t);
    });
    return 'granted';
  }

  /// 로그인했을 때: 이미 허용했으면 조용히 토큰을 새로 등록(권한은 묻지 않는다).
  static Future<void> refreshSilently() async {
    try {
      if (await permission() == 'granted') await enable();
    } catch (e) {
      debugPrint(tr('app.push.002', {'e': e}));
    }
  }

  /// 로그아웃 전에 부른다: 서버에서 이 기기 토큰을 지운다.
  static Future<void> disable() async {
    final prefs = await SharedPreferences.getInstance();
    final token = prefs.getString(_storeKey);
    if (token == null) return;
    await prefs.remove(_storeKey);
    await Api.removePushToken(token).catchError((_) => <String, dynamic>{});
  }
}
