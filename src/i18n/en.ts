/**
 * English app text (LNG-001, FR-LNG-006): the one home for every fixed word a converted screen shows. One line per
 * text; the name says where it shows (screen.part). {name} is filled in by the screen. A count has `.one` and `.other`
 * lines. Correcting a word is a change to its line here (or in zh.ts) only, and ships as an OTA.
 */
export const en = {
  // Shared
  'common.retry': 'Retry',
  'common.cancel': 'Cancel',
  'common.unknown': 'Unknown',
  'common.showPassword': 'Show password',
  'common.hidePassword': 'Hide password',
  'access.loadFailed': 'Couldn\'t load your access. Check your connection.',
  'access.disabled': 'This account is disabled. Ask your admin.',
  'access.noScreen': 'You don\'t have access to this screen.',
  'language.en': 'English',
  'language.zh': '中文',

  // Tabs
  'tabs.home': 'Home',
  'tabs.settings': 'Settings',

  // Sign in (LNG-SIGNIN)
  'signIn.subtitle': 'Sign in with your username and password.',
  'signIn.username': 'Username',
  'signIn.usernamePlaceholder': 'username',
  'signIn.password': 'Password',
  'signIn.submit': 'Sign in',
  'signIn.wrong': 'Wrong username or password.',
  'signIn.offline': 'Couldn’t sign in. Check your connection and try again.',

  // Process names (Home cards; later the process screens)
  'process.receiving': 'HR coil receiving',
  'process.big_slitting': 'Big slitting',
  'process.washing': 'Acid washing',
  'process.cold_rolling': 'Cold rolling',
  'process.small_slitting': 'Small slitting',
  'process.pipe_making': 'Pipe making',

  // Home (LNG-HOME-ZH)
  'home.short.receiving': 'Receiving',
  'home.short.big_slitting': 'Slit received coils',
  'home.short.washing': 'Acid pickling',
  'home.short.cold_rolling': 'Roll washed coils',
  'home.short.small_slitting': 'Slit rolled coils into strips',
  'home.short.pipe_making': 'Form strips into pipes',
  'home.loadFailed': 'Couldn\'t load today\'s figures. Check your connection.',
  'home.date': 'Today, {date}',
  'home.updated': 'Updated {time}',
  'home.updatedNone': 'Updated –',
  'home.noAccess': 'No access yet. Ask your admin.',
  'home.notBuilt': '{name} isn\'t in the app yet.',
  'home.now.available.one': '{n} coil available',
  'home.now.available.other': '{n} coils available',
  'home.now.coilsToSlit.one': '{n} coil to slit',
  'home.now.coilsToSlit.other': '{n} coils to slit',
  'home.now.toSlit': '{n} to slit',
  'home.now.notFinished': '{n} not finished',
  'home.now.ready': '{n} ready',
  'home.now.inWashing': '{n} in washing',
  'home.now.inRolling': '{n} in rolling',
  'home.now.running': '{n} running',
  'home.now.nothing': 'Nothing waiting',
  'home.today.none': 'none yet',
  'home.today.coil.one': '{n} coil',
  'home.today.coil.other': '{n} coils',
  'home.today.strip.one': '{n} strip',
  'home.today.strip.other': '{n} strips',
  'home.today.pipe.one': '{n} pipe',
  'home.today.pipe.other': '{n} pipes',
  'home.card.today': 'Today {main}',
  'home.card.notAvailable': 'not available',
  'home.card.label': '{name}. {now}. Today {today}',

  // Settings
  'settings.group.admin': 'Admin',
  'settings.users.title': 'Users',
  'settings.users.subtitle': 'Who can sign in, with their roles',
  'settings.users.active': '{n} active',
  'settings.roles.title': 'Roles',
  'settings.roles.subtitle': 'What each kind of job can see and do',
  'settings.roles.count.one': '{n} role',
  'settings.roles.count.other': '{n} roles',
  'settings.opening.title': 'Opening stock',
  'settings.opening.subtitle': 'Stock already on the floor',
  'settings.planner.title': 'Slitting planner',
  'settings.planner.subtitle': 'Plan a coil into strips · admin only',
  'settings.molds.title': 'Molds',
  'settings.molds.subtitle': 'Add, edit',
  'settings.gauges.title': 'Gauges',
  'settings.gauges.subtitle': 'Add, edit',
  'settings.machines.title': 'Manage machines',
  'settings.machines.subtitle': 'Add, edit, mold, gauge, operators',
  'settings.group.app': 'App',
  'settings.tolerance.title': 'Big Slitting tolerance',
  'settings.tolerance.loading': 'Loading…',
  'settings.tolerance.failed': 'Couldn\'t load. Check your connection.',
  'settings.tolerance.value': '{pct}% of the parent weight · read-only',
  'settings.version.title': 'Release version',
  'settings.version.value': '{version} · Build {build}',
  'settings.group.account': 'Account',
  'settings.signedInAs': 'Signed in as',
  'settings.signOut': 'Sign out',
  'settings.signOutFailed': 'Sign out failed',
  'settings.signOutOffline': 'Unable to sign out. Check your connection and try again.',

  // Add / Edit user: the Language section (LNG-USER-ADD, LNG-USER-EDIT)
  'users.language.title': 'Language',
  'users.language.hint': 'The app shows in this language for this person.',
} as const;

export type TextKey = keyof typeof en;
