import 'qchat_models.dart';

const qchatSelfName = '爱你';
const qchatSelfId = 'quyetguic';
const qchatSelfAvatar = 'assets/avatars/me.png';

class QChatDemoData {
  const QChatDemoData._();

  static QChatContact get self => const QChatContact(
    id: qchatSelfId,
    name: qchatSelfName,
    avatar: qchatSelfAvatar,
    wechatId: qchatSelfId,
    region: 'Vietnam',
    letter: 'A',
  );

  static List<QChatConversation> conversations() => [
    QChatConversation(
      id: 'love',
      title: '爱你',
      preview: 'hi',
      time: '19:55',
      avatar: 'assets/avatars/love.png',
      messages: [
        QChatMessage(id: 'm1', text: 'hi', outgoing: true, time: '19:55'),
      ],
    ),
    QChatConversation(
      id: 'file-transfer',
      title: 'File Transfer',
      preview: '',
      time: '',
      icon: 'transfer',
      kind: QChatConversationKind.selfFileTransfer,
    ),
    QChatConversation(
      id: 'service-accounts',
      title: 'Service Accounts',
      preview: '腾讯成长守护: 约好的游戏时...',
      time: '17:08',
      icon: 'service',
      kind: QChatConversationKind.service,
      messages: [
        QChatMessage(
          id: 's1',
          sender: '腾讯成长守护',
          text: '约好的游戏时间到了，记得放下手机休息一下。',
          outgoing: false,
          time: '17:08',
        ),
      ],
    ),
    QChatConversation(
      id: 'zhang',
      title: '张永刚',
      preview: '',
      time: '',
      avatar: 'assets/avatars/zhang.png',
    ),
    QChatConversation(
      id: 'wechat-team',
      title: 'WeChat Team',
      preview: 'Có sự cố với Phần hồi? Nhấ...',
      time: 'Yesterday 17:33',
      icon: 'wechat',
      kind: QChatConversationKind.official,
      verified: true,
      messages: [
        QChatMessage(
          id: 'w1',
          sender: 'WeChat Team',
          text: 'Có sự cố với Phần hồi? Nhấn để xem hướng dẫn khắc phục.',
          outgoing: false,
          time: 'Yesterday 17:33',
        ),
      ],
    ),
  ];

  static List<QChatContact> contacts() => const [
    QChatContact(
      id: 'love',
      name: '爱你',
      avatar: 'assets/avatars/love.png',
      wechatId: 'quyetguic',
      region: 'Vietnam',
      letter: 'A',
      verified: true,
    ),
    QChatContact(
      id: 'wechat-team',
      name: '微信团队',
      avatar: '',
      wechatId: 'wechatofficial',
      region: 'China',
      letter: 'W',
      isOfficial: true,
    ),
    QChatContact(
      id: 'file-transfer',
      name: '文件传输助手',
      avatar: '',
      wechatId: 'filehelper',
      region: '',
      letter: 'W',
      isOfficial: true,
    ),
    QChatContact(
      id: 'zhang',
      name: '张永刚',
      avatar: 'assets/avatars/zhang.png',
      wechatId: 'zyg0978',
      region: 'Vietnam Hanoi',
      letter: 'Z',
      whatsUp: '相信自己',
      source: 'People Nearby',
      addTime: '2026-10-21',
      verified: true,
    ),
  ];

  static List<QChatFavorite> favorites() => const [
    QChatFavorite(
      title: '安徽省科技馆',
      source: '安徽省科技馆 | 爱你',
      date: '11/1',
      gradient: [0xffe9f4ff, 0xffd8ebff],
    ),
  ];

  static List<QChatMiniProgram> recentPrograms() => const [
    QChatMiniProgram(
      name: 'PP充电站',
      colors: [0xff16c25a, 0xff06a94d],
      glyph: 'bolt',
      label: 'PP',
    ),
    QChatMiniProgram(
      name: '网上国网',
      colors: [0xff22b573, 0xff0d9a5d],
      glyph: 'play',
      label: '国网',
    ),
    QChatMiniProgram(
      name: '腾讯成长...',
      colors: [0xff3ddc84, 0xff12b45c],
      glyph: 'wechat',
      label: '成长',
    ),
    QChatMiniProgram(
      name: '广东省轻...',
      colors: [0xffa33a3a, 0xff7e2323],
      glyph: 'star',
      label: '轻',
    ),
    QChatMiniProgram(
      name: '附近的工...',
      colors: [0xff20c06a, 0xff0e9d53],
      glyph: 'miniProgram',
      label: '工作',
    ),
    QChatMiniProgram(
      name: '石志兴石',
      colors: [0xffef4d3c, 0xffc92e1f],
      glyph: 'star',
      label: '石',
    ),
  ];

  static List<QChatMiniProgram> commonPrograms() => const [
    QChatMiniProgram(
      name: '腾讯成长...',
      colors: [0xff38d980, 0xff0faf5a],
      glyph: 'wechat',
      label: '成长',
    ),
    QChatMiniProgram(
      name: 'PP充电站',
      colors: [0xff17c05b, 0xff079e49],
      glyph: 'bolt',
      label: 'PP',
    ),
    QChatMiniProgram(
      name: '网上国网',
      colors: [0xff2fc77c, 0xff0d9c60],
      glyph: 'play',
      label: '国网',
    ),
    QChatMiniProgram(
      name: '石志兴石',
      colors: [0xffe44a3a, 0xffbd2c1e],
      glyph: 'star',
      label: '石',
    ),
    QChatMiniProgram(
      name: '公众号小...',
      colors: [0xff3fbf7f, 0xff11965c],
      glyph: 'miniProgram',
      label: '公众',
    ),
    QChatMiniProgram(
      name: '绿泡泡短剧',
      colors: [0xff915cf5, 0xff6a35cc],
      glyph: 'play',
      label: '短剧',
    ),
  ];

  static List<QChatGame> games() => const [
    QChatGame(
      name: '挪一挪 对齐就消',
      tag: '休闲 | 益智',
      gradient: [0xffffb28a, 0xffff7a6b],
    ),
    QChatGame(name: '箭头一把', tag: '休闲', gradient: [0xff78d7a8, 0xff3fb37c]),
    QChatGame(name: '全民泡泡', tag: '消除', gradient: [0xff79c2ff, 0xff4a8ff7]),
    QChatGame(name: '欢乐消除', tag: '热门', gradient: [0xffffd36e, 0xffffa93b]),
  ];

  static List<QChatMoment> moments() => const [
    QChatMoment(
      id: 'mo1',
      author: '爱你',
      avatar: 'assets/avatars/love.png',
      text: '今天的天空像一颗薄荷糖。',
      time: '10 minutes ago',
      images: [
        [0xffa8e6ff, 0xff6fb7ff],
        [0xffffc6d9, 0xffff8fb2],
      ],
      likes: 12,
      comments: 3,
      gradient: [0xffa8e6ff, 0xffd8c7ff],
    ),
    QChatMoment(
      id: 'mo2',
      author: '张永刚',
      avatar: 'assets/avatars/zhang.png',
      text: 'Believe in yourself.',
      time: '2 hours ago',
      images: [
        [0xff3b4a5f, 0xff1e2834],
        [0xff91b5c3, 0xff47697a],
        [0xffd8b08c, 0xff9d6a45],
      ],
      likes: 8,
      comments: 1,
      gradient: [0xff7d9db5, 0xff33495c],
    ),
    QChatMoment(
      id: 'mo3',
      author: 'WeChat Team',
      avatar: '',
      text: 'QChat 4.0 is now available for Windows.',
      time: 'Yesterday',
      likes: 24,
      comments: 6,
      gradient: [0xffd9f7e5, 0xff9fe8c0],
    ),
  ];

  static List<QChatChannel> channels() => const [
    QChatChannel(
      title: 'A quiet morning in Hanoi',
      author: 'QChat Discover',
      views: '12.4k',
      gradient: [0xff9ed8ff, 0xffcac7ff],
    ),
    QChatChannel(
      title: 'Make a paper cup lamp',
      author: 'Handcraft Studio',
      views: '8.1k',
      gradient: [0xffffd6a5, 0xffffa1a1],
    ),
    QChatChannel(
      title: 'Tiny desk, big ideas',
      author: 'Workspace Notes',
      views: '5.7k',
      gradient: [0xffb8f2cf, 0xff8bd3ff],
    ),
  ];
}
