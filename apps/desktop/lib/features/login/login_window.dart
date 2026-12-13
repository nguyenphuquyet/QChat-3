import 'package:flutter/cupertino.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/design/qchat_icons.dart';
import '../../core/design/qchat_widgets.dart';
import '../../core/theme/qchat_colors.dart';
import '../../core/theme/qchat_theme.dart';
import '../../core/window/qchat_window_service.dart';
import '../../core/localization/strings.dart';

enum _LoginMode { account, qr, register }

/// Sign-in window.
///
/// The account tab posts to the same `/auth/login` endpoint the mobile app
/// uses, so the desktop shows the real friends and conversations of the
/// account instead of a demo inbox. New accounts can also be created here
/// through `/auth/register`, matching the mobile sign-up screen.
class LoginWindow extends StatefulWidget {
  const LoginWindow({
    super.key,
    required this.onAuthenticated,
    this.onSignIn,
    this.onRegister,
    this.initiallyDark = false,
  });

  final Future<void> Function({bool transferOnly}) onAuthenticated;

  /// Returns null on success, or a message to show under the form.
  final Future<String?> Function(String identifier, String password)? onSignIn;

  /// Returns null on success, or a message to show under the form.
  final Future<String?> Function({
    required String qchatId,
    required String email,
    required String nickname,
    required String password,
  })?
  onRegister;

  final bool initiallyDark;

  @override
  State<LoginWindow> createState() => _LoginWindowState();
}

class _LoginWindowState extends State<LoginWindow> {
  _LoginMode _mode = _LoginMode.account;
  final _identifier = TextEditingController();
  final _password = TextEditingController();
  final _passwordFocus = FocusNode();
  final _qchatId = TextEditingController();
  final _email = TextEditingController();
  final _nickname = TextEditingController();
  final _newPassword = TextEditingController();
  bool _busy = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _identifier.dispose();
    _password.dispose();
    _passwordFocus.dispose();
    _qchatId.dispose();
    _email.dispose();
    _nickname.dispose();
    _newPassword.dispose();
    super.dispose();
  }

  void _setMode(_LoginMode mode) {
    if (_mode == mode) return;
    setState(() {
      _mode = mode;
      _error = null;
    });
  }

  void _networkSettings() {
    showQChatDialog<void>(
      context,
      title: tr(context, 'QChat Settings'),
      message: tr(
        context,
        'Configure the network, proxy, and file download location.',
      ),
      actions: [
        QChatDialogAction(label: tr(context, 'Cancel'), value: null),
        QChatDialogAction(
          label: tr(context, 'Open Settings'),
          value: null,
          primary: true,
        ),
      ],
    );
  }

  Future<void> _submit() async {
    if (_busy) return;
    final identifier = _identifier.text.trim();
    final password = _password.text;
    if (identifier.isEmpty || password.isEmpty) {
      setState(() {
        _error = tr(context, 'Enter your QChat ID or email and your password.');
      });
      return;
    }
    final signIn = widget.onSignIn;
    if (signIn == null) {
      setState(
        () => _error = tr(context, 'Sign-in is unavailable in this window.'),
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final error = await signIn(identifier, password);
    if (!mounted) return;
    if (error == null) {
      await widget.onAuthenticated();
      return;
    }
    setState(() {
      _busy = false;
      _error = error;
    });
  }

  void _qrUnavailable() {
    showQChatToast(
      context,
      tr(
        context,
        'QR sign-in is not available on desktop yet. Use your account and password.',
      ),
    );
  }

  Future<void> _submitRegister() async {
    if (_busy) return;
    final qchatId = _qchatId.text.trim();
    final email = _email.text.trim();
    final nickname = _nickname.text.trim();
    final password = _newPassword.text;
    if (qchatId.isEmpty || email.isEmpty || nickname.isEmpty) {
      setState(() {
        _error = tr(context, 'Choose a QChat ID, an email and a display name.');
      });
      return;
    }
    if (!RegExp(r'^[a-z][a-z0-9_]{3,23}$').hasMatch(qchatId)) {
      setState(() {
        _error = tr(
          context,
          'The QChat ID starts with a letter and is 4-24 lowercase letters, numbers or underscores.',
        );
      });
      return;
    }
    if (password.length < 6) {
      setState(
        () =>
            _error = tr(context, 'Use at least 6 characters for the password.'),
      );
      return;
    }
    final register = widget.onRegister;
    if (register == null) {
      setState(
        () =>
            _error = tr(context, 'Registration is unavailable in this window.'),
      );
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    final error = await register(
      qchatId: qchatId,
      email: email,
      nickname: nickname,
      password: password,
    );
    if (!mounted) return;
    if (error == null) {
      await widget.onAuthenticated();
      return;
    }
    setState(() {
      _busy = false;
      _error = error;
    });
  }

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: QChatColors.transparent,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(8),
        child: Container(
          color: const Color(0xfffbfbfb),
          child: Column(
            children: [
              _LoginTitleBar(
                onSettings: _networkSettings,
                onClose: QChatWindowService.instance.close,
              ),
              Expanded(
                child: AnimatedSwitcher(
                  duration: const Duration(milliseconds: 220),
                  switchInCurve: Curves.easeOut,
                  switchOutCurve: Curves.easeIn,
                  child: switch (_mode) {
                    _LoginMode.account => _AccountStage(
                      key: const ValueKey('account'),
                      identifier: _identifier,
                      password: _password,
                      passwordFocus: _passwordFocus,
                      obscure: _obscure,
                      busy: _busy,
                      error: _error,
                      onSubmit: _submit,
                      onToggleObscure: () =>
                          setState(() => _obscure = !_obscure),
                      onUseQr: () => _setMode(_LoginMode.qr),
                      onCreateAccount: () => _setMode(_LoginMode.register),
                    ),
                    _LoginMode.register => _RegisterStage(
                      key: const ValueKey('register'),
                      qchatId: _qchatId,
                      email: _email,
                      nickname: _nickname,
                      password: _newPassword,
                      busy: _busy,
                      error: _error,
                      obscure: _obscure,
                      onSubmit: _submitRegister,
                      onToggleObscure: () =>
                          setState(() => _obscure = !_obscure),
                      onUseAccount: () => _setMode(_LoginMode.account),
                    ),
                    _LoginMode.qr => _QrStage(
                      key: const ValueKey('qr'),
                      onUseAccount: () => _setMode(_LoginMode.account),
                      onScan: _qrUnavailable,
                    ),
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _LoginTitleBar extends StatelessWidget {
  const _LoginTitleBar({required this.onSettings, required this.onClose});

  final VoidCallback onSettings;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) => SizedBox(
    height: 54,
    child: Row(
      children: [
        const SizedBox(width: 24),
        Text(
          'QChat',
          style: TextStyle(
            color: qchatInk(context),
            fontSize: 14,
            fontWeight: FontWeight.w500,
          ),
        ),
        Expanded(
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onPanStart: (_) => QChatWindowService.instance.startDragging(),
            child: const SizedBox.expand(),
          ),
        ),
        QChatIconButton(
          icon: 'settings',
          size: 30,
          iconSize: 17,
          color: qchatMuted(context),
          onTap: onSettings,
        ),
        const SizedBox(width: 6),
        _LoginCaptionButton(icon: 'close', onTap: onClose, close: true),
        const SizedBox(width: 12),
      ],
    ),
  );
}

class _LoginCaptionButton extends StatefulWidget {
  const _LoginCaptionButton({
    required this.icon,
    required this.onTap,
    this.close = false,
  });

  final String icon;
  final VoidCallback onTap;
  final bool close;

  @override
  State<_LoginCaptionButton> createState() => _LoginCaptionButtonState();
}

class _LoginCaptionButtonState extends State<_LoginCaptionButton> {
  bool _hover = false;

  @override
  Widget build(BuildContext context) {
    final tint = widget.close ? const Color(0xffeeeeee) : qchatHover(context);
    return MouseRegion(
      cursor: SystemMouseCursors.click,
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: widget.onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 90),
          width: 30,
          height: 30,
          decoration: BoxDecoration(
            color: _hover ? tint : tint.withValues(alpha: 0),
            borderRadius: BorderRadius.circular(4),
          ),
          child: Center(
            child: QChatIcon(widget.icon, size: 16, color: qchatMuted(context)),
          ),
        ),
      ),
    );
  }
}

class _AccountStage extends StatelessWidget {
  const _AccountStage({
    super.key,
    required this.identifier,
    required this.password,
    required this.passwordFocus,
    required this.obscure,
    required this.busy,
    required this.error,
    required this.onSubmit,
    required this.onToggleObscure,
    required this.onUseQr,
    required this.onCreateAccount,
  });

  final TextEditingController identifier;
  final TextEditingController password;
  final FocusNode passwordFocus;
  final bool obscure;
  final bool busy;
  final String? error;
  final VoidCallback onSubmit;
  final VoidCallback onToggleObscure;
  final VoidCallback onUseQr;
  final VoidCallback onCreateAccount;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(38, 18, 38, 28),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: QChatAvatar(
                  asset: 'assets/branding.png',
                  size: 58,
                  radius: 14,
                  label: 'Q',
                ),
              ),
              const SizedBox(height: 16),
              Text(
                tr(context, 'Sign in to QChat'),
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: qchatInk(context),
                  fontSize: 18,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                tr(context, 'Use the same account as the QChat mobile app.'),
                textAlign: TextAlign.center,
                style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
              ),
              const SizedBox(height: 26),
              _FieldLabel(text: tr(context, 'QChat ID or email')),
              const SizedBox(height: 6),
              _LoginField(
                controller: identifier,
                hint: 'qchat_id or name@example.com',
                enabled: !busy,
                icon: 'user',
                textInputAction: TextInputAction.next,
                onSubmitted: (_) => passwordFocus.requestFocus(),
              ),
              const SizedBox(height: 14),
              _FieldLabel(text: tr(context, 'Password')),
              const SizedBox(height: 6),
              _LoginField(
                controller: password,
                hint: tr(context, 'Your password'),
                enabled: !busy,
                icon: 'lock',
                obscure: obscure,
                focusNode: passwordFocus,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => onSubmit(),
                suffix: GestureDetector(
                  onTap: onToggleObscure,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    child: Text(
                      obscure ? tr(context, 'Show') : tr(context, 'Hide'),
                      style: TextStyle(
                        color: QChatColors.green,
                        fontSize: 11.5,
                      ),
                    ),
                  ),
                ),
              ),
              AnimatedSize(
                duration: const Duration(milliseconds: 140),
                alignment: Alignment.topLeft,
                child: error == null
                    ? const SizedBox(width: double.infinity)
                    : Padding(
                        padding: const EdgeInsets.only(top: 12),
                        child: Text(
                          tr(context, error!),
                          style: const TextStyle(
                            color: QChatColors.red,
                            fontSize: 11.5,
                            height: 1.35,
                          ),
                        ),
                      ),
              ),
              const SizedBox(height: 18),
              GestureDetector(
                onTap: busy ? null : onSubmit,
                child: MouseRegion(
                  cursor: busy
                      ? SystemMouseCursors.basic
                      : SystemMouseCursors.click,
                  child: Container(
                    height: 38,
                    decoration: BoxDecoration(
                      color: busy ? QChatColors.greenDark : QChatColors.green,
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Center(
                      child: busy
                          ? const QChatSpinner(
                              size: 16,
                              color: QChatColors.white,
                            )
                          : Text(
                              tr(context, 'Sign In'),
                              style: TextStyle(
                                color: QChatColors.white,
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 28),
              Center(
                child: QtLinkText(
                  text: tr(context, 'Scan QR code instead'),
                  fontSize: 12,
                  color: QChatColors.green,
                  onTap: busy ? null : onUseQr,
                ),
              ),
              const SizedBox(height: 10),
              Center(
                child: QtLinkText(
                  text: tr(context, 'Create a QChat account'),
                  fontSize: 12,
                  color: QChatColors.blue,
                  onTap: busy ? null : onCreateAccount,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _RegisterStage extends StatelessWidget {
  const _RegisterStage({
    super.key,
    required this.qchatId,
    required this.email,
    required this.nickname,
    required this.password,
    required this.busy,
    required this.error,
    required this.obscure,
    required this.onSubmit,
    required this.onToggleObscure,
    required this.onUseAccount,
  });

  final TextEditingController qchatId;
  final TextEditingController email;
  final TextEditingController nickname;
  final TextEditingController password;
  final bool busy;
  final String? error;
  final bool obscure;
  final VoidCallback onSubmit;
  final VoidCallback onToggleObscure;
  final VoidCallback onUseAccount;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 420),
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(38, 14, 38, 22),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: QChatAvatar(
                  asset: 'assets/branding.png',
                  size: 46,
                  radius: 12,
                  label: 'Q',
                ),
              ),
              const SizedBox(height: 10),
              Text(
                tr(context, 'Create your QChat account'),
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: qchatInk(context),
                  fontSize: 17,
                  fontWeight: FontWeight.w500,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                tr(
                  context,
                  'The same account then works on mobile and desktop.',
                ),
                textAlign: TextAlign.center,
                style: TextStyle(color: qchatMuted(context), fontSize: 11),
              ),
              const SizedBox(height: 18),
              _FieldLabel(text: tr(context, 'QChat ID')),
              const SizedBox(height: 5),
              _LoginField(
                controller: qchatId,
                hint: 'e.g. nguyenphuquyet',
                enabled: !busy,
                icon: 'at',
                textInputAction: TextInputAction.next,
              ),
              const SizedBox(height: 10),
              _FieldLabel(text: tr(context, 'Email')),
              const SizedBox(height: 5),
              _LoginField(
                controller: email,
                hint: 'name@example.com',
                enabled: !busy,
                icon: 'message',
                textInputAction: TextInputAction.next,
              ),
              const SizedBox(height: 10),
              _FieldLabel(text: tr(context, 'Display name')),
              const SizedBox(height: 5),
              _LoginField(
                controller: nickname,
                hint: tr(context, 'How friends see you'),
                enabled: !busy,
                icon: 'user',
                textInputAction: TextInputAction.next,
              ),
              const SizedBox(height: 10),
              _FieldLabel(text: tr(context, 'Password')),
              const SizedBox(height: 5),
              _LoginField(
                controller: password,
                hint: tr(context, 'At least 6 characters'),
                enabled: !busy,
                icon: 'lock',
                obscure: obscure,
                textInputAction: TextInputAction.done,
                onSubmitted: (_) => onSubmit(),
                suffix: GestureDetector(
                  onTap: onToggleObscure,
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 10),
                    child: Text(
                      obscure ? tr(context, 'Show') : tr(context, 'Hide'),
                      style: const TextStyle(
                        color: QChatColors.green,
                        fontSize: 11.5,
                      ),
                    ),
                  ),
                ),
              ),
              AnimatedSize(
                duration: const Duration(milliseconds: 140),
                alignment: Alignment.topLeft,
                child: error == null
                    ? const SizedBox(width: double.infinity)
                    : Padding(
                        padding: const EdgeInsets.only(top: 10),
                        child: Text(
                          tr(context, error!),
                          style: const TextStyle(
                            color: QChatColors.red,
                            fontSize: 11.5,
                            height: 1.35,
                          ),
                        ),
                      ),
              ),
              const SizedBox(height: 16),
              GestureDetector(
                onTap: busy ? null : onSubmit,
                child: MouseRegion(
                  cursor: busy
                      ? SystemMouseCursors.basic
                      : SystemMouseCursors.click,
                  child: Container(
                    height: 38,
                    decoration: BoxDecoration(
                      color: busy ? QChatColors.greenDark : QChatColors.green,
                      borderRadius: BorderRadius.circular(4),
                    ),
                    child: Center(
                      child: busy
                          ? const QChatSpinner(
                              size: 16,
                              color: QChatColors.white,
                            )
                          : Text(
                              tr(context, 'Create Account'),
                              style: TextStyle(
                                color: QChatColors.white,
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Center(
                child: QtLinkText(
                  text: tr(context, 'I already have an account'),
                  fontSize: 12,
                  color: QChatColors.green,
                  onTap: busy ? null : onUseAccount,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _FieldLabel extends StatelessWidget {
  const _FieldLabel({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) => Text(
    text,
    style: TextStyle(color: qchatSecondary(context), fontSize: 11.5),
  );
}

class _LoginField extends StatelessWidget {
  const _LoginField({
    required this.controller,
    required this.hint,
    this.enabled = true,
    this.icon,
    this.obscure = false,
    this.focusNode,
    this.textInputAction,
    this.onSubmitted,
    this.suffix,
  });

  final TextEditingController controller;
  final String hint;
  final bool enabled;
  final String? icon;
  final bool obscure;
  final FocusNode? focusNode;
  final TextInputAction? textInputAction;
  final ValueChanged<String>? onSubmitted;
  final Widget? suffix;

  @override
  Widget build(BuildContext context) {
    return CupertinoTextField(
      controller: controller,
      focusNode: focusNode,
      enabled: enabled,
      obscureText: obscure,
      placeholder: hint,
      textInputAction: textInputAction,
      onSubmitted: onSubmitted,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
      style: TextStyle(color: qchatInk(context), fontSize: 13),
      placeholderStyle: TextStyle(color: qchatMuted(context), fontSize: 12.5),
      cursorColor: QChatColors.green,
      decoration: BoxDecoration(
        color: qchatFill(context),
        borderRadius: BorderRadius.circular(4),
        border: Border.all(color: qchatLine(context), width: .6),
      ),
      prefix: icon == null
          ? null
          : Padding(
              padding: const EdgeInsets.only(left: 12, right: 6),
              child: QChatIcon(icon!, size: 15, color: qchatMuted(context)),
            ),
      suffix: suffix,
    );
  }
}

class _QrStage extends StatelessWidget {
  const _QrStage({super.key, required this.onUseAccount, required this.onScan});

  final VoidCallback onUseAccount;
  final VoidCallback onScan;

  @override
  Widget build(BuildContext context) => Center(
    child: ConstrainedBox(
      constraints: const BoxConstraints(maxWidth: 420),
      child: Column(
        children: [
          const SizedBox(height: 34),
          QChatTooltip(
            message: tr(context, 'QR sign-in needs phone approval'),
            placement: TooltipPlacement.bottom,
            child: GestureDetector(
              onTap: onScan,
              child: Container(
                padding: const EdgeInsets.all(8),
                color: QChatColors.white,
                child: QrImageView(
                  data: 'qchat://desktop/sign-in',
                  version: QrVersions.auto,
                  size: 180,
                  padding: EdgeInsets.zero,
                  backgroundColor: QChatColors.white,
                  errorCorrectionLevel: QrErrorCorrectLevel.H,
                  embeddedImage: const AssetImage('assets/branding.png'),
                  embeddedImageStyle: const QrEmbeddedImageStyle(
                    size: Size(36, 36),
                  ),
                  eyeStyle: const QrEyeStyle(
                    eyeShape: QrEyeShape.square,
                    color: QChatColors.black,
                  ),
                  dataModuleStyle: const QrDataModuleStyle(
                    dataModuleShape: QrDataModuleShape.square,
                    color: QChatColors.black,
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 24),
          GestureDetector(
            onTap: onScan,
            child: Text(
              tr(context, 'Scan to log in'),
              style: TextStyle(color: QChatColors.green, fontSize: 14),
            ),
          ),
          const SizedBox(height: 8),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 42),
            child: Text(
              tr(
                context,
                'Open QChat on your phone and scan this code. Phone approval '
                'is not wired up on desktop yet.',
              ),
              textAlign: TextAlign.center,
              style: TextStyle(color: qchatMuted(context), fontSize: 11.5),
            ),
          ),
          const Spacer(),
          QtLinkText(
            text: tr(context, 'Sign in with account and password'),
            fontSize: 12.5,
            color: QChatColors.green,
            onTap: onUseAccount,
          ),
          const SizedBox(height: 32),
        ],
      ),
    ),
  );
}
