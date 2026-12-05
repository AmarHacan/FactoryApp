import type { TextKey } from './en.ts';

/**
 * Simplified Chinese app text (LNG-001, FR-LNG-006): same names as en.ts. A line left out shows the English text.
 * Drafted by the developer; the owner checks the English | 中文 list before each part is released.
 */
export const zh: Partial<Record<TextKey, string>> = {
  // Shared
  'common.retry': '重试',
  'common.cancel': '取消',
  'common.unknown': '未知',
  'common.showPassword': '显示密码',
  'common.hidePassword': '隐藏密码',
  'access.loadFailed': '无法加载你的权限。请检查网络连接。',
  'access.disabled': '此账号已停用。请联系管理员。',
  'access.noScreen': '你没有此页面的权限。',

  // Tabs
  'tabs.home': '首页',
  'tabs.settings': '设置',

  // Sign in (LNG-SIGNIN)
  'signIn.subtitle': '请输入用户名和密码登录。',
  'signIn.username': '用户名',
  'signIn.usernamePlaceholder': '用户名',
  'signIn.password': '密码',
  'signIn.submit': '登录',
  'signIn.wrong': '用户名或密码错误。',
  'signIn.offline': '无法登录。请检查网络连接后重试。',

  // Process names
  'process.receiving': '热卷收货',
  'process.big_slitting': '大纵剪机',
  'process.washing': '酸洗',
  'process.cold_rolling': '冷轧',
  'process.small_slitting': '小分条',
  'process.pipe_making': '制管',

  // Home (LNG-HOME-ZH)
  'home.short.receiving': '收货',
  'home.short.big_slitting': '分切来料钢卷',
  'home.short.washing': '酸洗',
  'home.short.cold_rolling': '轧制清洗后的钢卷',
  'home.short.small_slitting': '冷轧卷分切成钢带',
  'home.short.pipe_making': '钢带制成钢管',
  'home.loadFailed': '无法加载今日数据。请检查网络连接。',
  'home.date': '今天，{date}',
  'home.updated': '更新于 {time}',
  'home.updatedNone': '更新于 –',
  'home.noAccess': '暂无权限。请联系管理员。',
  'home.notBuilt': '{name}尚未上线。',
  'home.now.available.one': '可用 {n} 卷',
  'home.now.available.other': '可用 {n} 卷',
  'home.now.coilsToSlit.one': '待分条 {n} 卷',
  'home.now.coilsToSlit.other': '待分条 {n} 卷',
  'home.now.toSlit': '待分条 {n}',
  'home.now.notFinished': '未完成 {n}',
  'home.now.ready': '就绪 {n}',
  'home.now.inWashing': '清洗中 {n}',
  'home.now.inRolling': '轧制中 {n}',
  'home.now.running': '运行中 {n}',
  'home.now.nothing': '无待处理',
  'home.today.none': '暂无',
  'home.today.coil.one': '{n} 卷',
  'home.today.coil.other': '{n} 卷',
  'home.today.strip.one': '{n} 条',
  'home.today.strip.other': '{n} 条',
  'home.today.pipe.one': '{n} 支',
  'home.today.pipe.other': '{n} 支',
  'home.card.today': '今日 {main}',
  'home.card.notAvailable': '不可用',
  'home.card.label': '{name}。{now}。今日 {today}',

  // Settings
  'settings.group.admin': '管理',
  'settings.users.title': '用户',
  'settings.users.subtitle': '可登录的人员及其角色',
  'settings.users.active': '启用 {n} 人',
  'settings.roles.title': '角色',
  'settings.roles.subtitle': '每类岗位可查看和操作的内容',
  'settings.roles.count.one': '{n} 个角色',
  'settings.roles.count.other': '{n} 个角色',
  'settings.opening.title': '期初库存',
  'settings.opening.subtitle': '车间现有库存',
  'settings.planner.title': '分条规划',
  'settings.planner.subtitle': '将钢卷规划为钢带 · 仅管理员',
  'settings.molds.title': '模具',
  'settings.molds.subtitle': '添加、编辑',
  'settings.gauges.title': '规格',
  'settings.gauges.subtitle': '添加、编辑',
  'settings.machines.title': '机器管理',
  'settings.machines.subtitle': '添加、编辑、模具、规格、操作员',
  'settings.group.app': '应用',
  'settings.tolerance.title': '大纵剪机公差',
  'settings.tolerance.loading': '加载中…',
  'settings.tolerance.failed': '无法加载。请检查网络连接。',
  'settings.tolerance.value': '母卷重量的 {pct}% · 只读',
  'settings.version.title': '版本',
  'settings.version.value': '{version} · 构建 {build}',
  'settings.group.account': '账号',
  'settings.signedInAs': '当前登录',
  'settings.signOut': '退出登录',
  'settings.signOutFailed': '退出失败',
  'settings.signOutOffline': '无法退出登录。请检查网络连接后重试。',

  // Add / Edit user: the Language section
  'users.language.title': '语言',
  'users.language.hint': '应用将以此语言为该用户显示。',
};
