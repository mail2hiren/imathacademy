/* ============================================================
   iMathAcademy — Student dashboard
   ------------------------------------------------------------
   One template, assembled from blocks. What renders is decided
   by portal/js/student-profiles.js, not by branching here.

   This replaced three independently-maintained template
   branches. Those branches drifted, which is how content
   intended for older students reached younger ones. A block
   now renders only when its flag is on, and there is exactly
   one place that flag can be set.

   Adding a feature: write a block, add a flag. Not three edits.
   ============================================================ */

function buildDashboard(profile, stats, group, session_user_id) {
  var P = profileFor(group);

  var ctx = {
    P:       P,
    group:   group,
    uid:     session_user_id,
    stats:   stats || {},
    name:    profile.full_name || 'Student',
    first:   (profile.full_name || 'Student').split(' ')[0],
    age:     getAgeFromDOB(profile.date_of_birth),
    level:   dashLevel(profile),
    subject: dashSubject(),
    xp:      profile.xp_points  || 0,
    streak:  profile.streak_days || 0
  };
  ctx.xpNext = (Math.floor(ctx.xp / 500) + 1) * 500;
  ctx.xpPct  = Math.min(100, Math.round((ctx.xp % 500) / 500 * 100));

  paintChrome(ctx);

  var blocks = [
    heroBlock(ctx),
    '<div id="todaysQuestCard"></div>',
    '<div id="vcDashCard" style="display:none;margin-bottom:14px;"></div>'
  ];

  if (P.show.quickActions)  blocks.push(actionsBlock(ctx));
  else                      blocks.push(simpleActionsBlock(ctx));

  if (P.show.stickers)      blocks.push(stickerBlock(ctx));
  if (P.show.badges)        blocks.push(badgeBlock(ctx));
  if (P.show.levelProgress) blocks.push(levelBlock(ctx));
  blocks.push('<div id="journeyMapSlot"></div>');
  blocks.push('<div id="levelJourneySlot"></div>');
  if (P.show.leaderboard)   blocks.push(leaderboardBlock(ctx));
  if (P.mascot)             blocks.push(mascotBlock(ctx));

  /* The programme cards go in with the other blocks rather than
     being inserted afterwards. Inserting them first and letting this
     line run meant they appeared and then vanished — the same
     mistake as the Vedic plan cards. */
  if (typeof Programs !== 'undefined' && Programs.all().length > 1) {
    /* A heading above the cards, so a child doing two subjects knows
       the screen below belongs to ONE of them. Without it, "Level 2"
       and "4 worksheets" could be either subject — which is what made
       the two-subject journey confusing. */
    var nowCfg = Programs.config(Programs.current());
    blocks.unshift('<div style="margin-bottom:16px;">' +
      '<div style="font-size:.72rem;font-weight:900;letter-spacing:.9pt;' +
        'text-transform:uppercase;color:#8892A4;margin-bottom:8px;">' +
        'What are you learning today?</div>' +
      Programs.cardsHtml(window._programWaiting || {}) +
      '<div style="font-size:.82rem;color:' + nowCfg.ink + ';background:' + nowCfg.soft +
        ';border-radius:12px;padding:9px 13px;margin-top:3px;font-weight:800;">' +
        nowCfg.icon + ' Everything below is your ' + nowCfg.name + '</div>' +
    '</div>');
  }

  document.getElementById('mainContent').innerHTML = blocks.join('\n');

  /* The championship card, when there is one to show. It is fetched
     after the dashboard is drawn so the page never waits on it, and
     it appears only when something is actually happening — no empty
     "Competition" sitting there for eleven months of the year. */
  paintChampionship();
}

async function paintChampionship() {
  if (typeof sb === 'undefined') return;
  try {
    var c = await sb.from('competitions').select('*')
      .eq('program_code', dashSubject()).neq('status', 'draft')
      .order('held_on', { ascending: false }).limit(1);
    var comp = (c.data || [])[0];
    if (!comp) return;

    var s = await sb.auth.getSession();
    if (!s.data.session) return;
    var e = await sb.from('competition_entries').select('*')
      .eq('competition_id', comp.id).eq('student_id', s.data.session.user.id).maybeSingle();
    var entry = e.data || null;

    /* Closed and not revealed, with nothing of theirs to show, is the
       one state worth staying quiet about. */
    if (comp.status === 'closed' && !entry) return;

    var when = new Date(comp.held_on + 'T00:00:00')
      .toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

    var line, action;
    if (comp.status === 'open' && !entry) {
      line = 'Open now \u2014 three rounds, ' + comp.minutes + ' minutes';
      action = 'Start';
    } else if (comp.status === 'open' && entry && !entry.finished_at) {
      line = 'You are part way through \u2014 round ' + entry.round_no;
      action = 'Carry on';
    } else if (entry && entry.finished_at && comp.status === 'revealed') {
      line = 'The results are in';
      action = 'See how you did';
    } else if (entry && entry.finished_at) {
      line = 'You finished \u2014 ' + entry.correct + ' of ' + entry.attempted + ' right';
      action = 'See your round';
    } else {
      line = when;
      action = 'Have a look';
    }

    var card = '<a href="competition.html" style="display:block;text-decoration:none;' +
      'background:linear-gradient(135deg,#FFF8E1,#FFF4E8);border:2px solid #E6C26B;' +
      'border-radius:16px;padding:15px 17px;margin-bottom:16px;color:#16324F;">' +
      '<div style="display:flex;align-items:center;gap:11px;">' +
        '<span style="font-size:1.7rem;">\uD83C\uDFC6</span>' +
        '<span><span style="display:block;font-weight:900;font-size:1rem;">' +
          String(comp.name).replace(/[&<>]/g, '') + '</span>' +
        '<span style="display:block;font-size:.82rem;color:#8a6d1f;font-weight:700;">' +
          line + '</span></span>' +
        '<span style="margin-left:auto;font-weight:900;color:#B8860B;font-size:.86rem;">' +
          action + ' \u2192</span>' +
      '</div></a>';

    var host = document.getElementById('mainContent');
    if (host) host.insertAdjacentHTML('afterbegin', card);
  } catch (err) {
    /* A championship is a nice-to-have on this screen; if it cannot be
       read the dashboard must still work. */
    console.warn('Could not read the championship:', err.message);
  }
}

/* ── Topbar and sidebar ──────────────────────────────────── */
function paintChrome(ctx) {
  var g = document.getElementById('topbarGreeting');
  if (g) g.textContent = greet() + ', ' + ctx.first + '! 🙏';

  if (window.innerWidth <= 768) {
    var ml = document.getElementById('mobileLogout');
    if (ml) ml.style.display = 'flex';
  }

  var av = document.getElementById('desktopAv');
  var nm = document.getElementById('desktopName');
  var gp = document.getElementById('desktopGroup');
  if (av) av.textContent = initials(ctx.name);
  if (nm) nm.textContent = ctx.name;
  if (gp) gp.textContent = ctx.P.label + ' · ' + ctx.P.ages;

  if (ctx.stats.homeworkPending > 0) {
    var hb = document.getElementById('hwBadge');
    if (hb) hb.style.display = 'flex';
  }
}

/* ── Hero ─────────────────────────────────────────────────────
   Three tones, because a five-year-old and a fourteen-year-old
   genuinely need different framing. The tone comes from the
   profile, so it cannot be set anywhere else.
   ─────────────────────────────────────────────────────────── */
function heroBlock(ctx) {
  if (ctx.P.tone === 'playful')  return heroPlayful(ctx);
  if (ctx.P.tone === 'direct')   return heroDirect(ctx);
  return heroEncouraging(ctx);
}

function heroPlayful(ctx) {
  var m = ctx.P.mascot;
  var stars = '';
  for (var i = 0; i < 7; i++) {
    var on = i < ctx.streak;
    stars += '<span style="font-size:' + (on ? '1.6' : '1.2') + 'rem;opacity:' +
             (on ? 1 : .2) + ';transition:all .3s;">⭐</span>';
  }
  var streakLine = ctx.streak === 0
    ? 'Come and play today to start your stars!'
    : ctx.streak + ' day' + (ctx.streak !== 1 ? 's' : '') + ' in a row! ' +
      (ctx.streak < 7 ? (7 - ctx.streak) + ' more for a SUPER STAR badge!' : 'AMAZING streak! 🎉');

  return '' +
  '<div style="background:linear-gradient(135deg,#E91E8C,#9C27B0);border-radius:20px;padding:20px;margin-bottom:14px;color:#fff;text-align:center;position:relative;overflow:hidden;">' +
    '<div style="position:absolute;top:-10px;left:-10px;font-size:60px;opacity:.1;">' + m.emoji + '</div>' +
    '<div style="position:absolute;bottom:-10px;right:-10px;font-size:60px;opacity:.1;">⭐</div>' +
    '<div style="font-size:52px;margin-bottom:8px;">' + m.emoji + '</div>' +
    '<div class="tiny-name" style="font-size:1.1rem;font-weight:800;margin-bottom:4px;">Hello ' + ctx.first + '! 🙏</div>' +
    '<div style="font-size:.82rem;opacity:.85;margin-bottom:14px;">"Ready to do some maths magic today?"</div>' +
    '<div style="display:flex;justify-content:center;gap:5px;margin-bottom:8px;flex-wrap:wrap;">' + stars + '</div>' +
    '<div class="tiny-streak-num" style="display:none;">' + ctx.streak + '</div>' +
    '<div style="font-size:.72rem;opacity:.8;">' + streakLine + '</div>' +
  '</div>';
}

function heroEncouraging(ctx) {
  return '' +
  '<div class="hero">' +
    '<div class="hero-top">' +
      '<div>' +
        '<div class="hero-greeting">' + greet() + '!</div>' +
        '<div class="hero-name">' + ctx.name + ' 🌟</div>' +
        '<div class="hero-sub">Level ' + ctx.level + ' · ' + levelName(ctx.level) +
          (ctx.age ? ' · Age ' + ctx.age : '') + '</div>' +
      '</div>' +
      '<div class="streak-box">' +
        '<div class="streak-icon">🔥</div>' +
        '<div class="streak-num">' + ctx.streak + '</div>' +
        '<div class="streak-label">day streak</div>' +
      '</div>' +
    '</div>' +
    (ctx.P.show.xpBar ?
    '<div class="xp-wrap">' +
      '<div class="xp-labels"><span>⚡ ' + ctx.xp + ' XP</span><span>' + ctx.xpNext + ' XP → Level up!</span></div>' +
      '<div class="xp-bar"><div class="xp-fill" style="width:' + ctx.xpPct + '%"></div></div>' +
      '<div class="xp-hint">' + (100 - ctx.xpPct) + '% to go — keep going!</div>' +
    '</div>' : '') +
  '</div>';
}

function heroDirect(ctx) {
  var lb   = ctx.stats.leaderboard || [];
  var myIx = lb.findIndex(function (l) { return l.id === ctx.uid; });
  var rankLine = lb.length && myIx > -1
    ? 'Rank #' + (myIx + 1) + ' in batch this week'
    : 'Keep practising to enter the leaderboard';

  return '' +
  '<div style="background:linear-gradient(135deg,#0D47A1,#1A237E);border-radius:20px;padding:18px;margin-bottom:14px;color:#fff;position:relative;overflow:hidden;">' +
    '<div style="position:absolute;top:0;right:0;width:100px;height:100%;background:linear-gradient(135deg,transparent,rgba(255,255,255,.03));border-radius:20px;"></div>' +
    '<div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:14px;gap:10px;">' +
      '<div>' +
        '<div style="font-size:.72rem;opacity:.6;text-transform:uppercase;letter-spacing:.5px;margin-bottom:2px;">Level ' +
          ctx.level + ' · ' + levelName(ctx.level) + '</div>' +
        '<div style="font-size:1.15rem;font-weight:800;">' + ctx.name + ' 🚀</div>' +
        '<div style="font-size:.75rem;opacity:.7;margin-top:2px;">' + rankLine + '</div>' +
      '</div>' +
      '<div style="text-align:right;background:rgba(255,255,255,.12);border-radius:10px;padding:8px 12px;flex-shrink:0;">' +
        '<div style="font-size:1.2rem;font-weight:800;color:#FFD600;">🔥 ' + ctx.streak + '</div>' +
        '<div style="font-size:.65rem;opacity:.7;">day streak</div>' +
      '</div>' +
    '</div>' +
    '<div style="font-size:.72rem;opacity:.7;margin-bottom:5px;display:flex;justify-content:space-between;">' +
      '<span>⚡ ' + ctx.xp + ' XP</span><span>' + Math.max(0, ctx.xpNext - ctx.xp) + ' XP to next level</span>' +
    '</div>' +
    '<div style="height:8px;background:rgba(255,255,255,.15);border-radius:20px;overflow:hidden;">' +
      '<div style="height:100%;width:' + ctx.xpPct + '%;background:linear-gradient(90deg,#FFD600,#FF6F00);border-radius:20px;"></div>' +
    '</div>' +
  '</div>';
}

/* ── Actions ─────────────────────────────────────────────── */
function actionTile(href, bg, emoji, name, sub, badge) {
  return '<a href="' + href + '" class="action-btn" style="background:' + bg + ';text-decoration:none;">' +
    '<span class="action-emoji">' + emoji + '</span>' +
    '<div class="action-name">' + name + '</div>' +
    '<div class="action-sub">' + sub + '</div>' +
    (badge ? '<span class="action-badge">' + badge + '</span>' : '') +
  '</a>';
}

function actionsBlock(ctx) {
  var pending = ctx.stats.homeworkPending || 0;
  var tiles = [
    actionTile(practiceHref(ctx), 'linear-gradient(145deg,#1565C0,#1976D2)', '⚡',
               'Practice now', (ctx.subject === 'vedic' ? 'Vedic methods' : 'Flash cards') + ' · Level ' + ctx.level, '+10 XP'),
    actionTile('worksheets.html', 'linear-gradient(145deg,#E65100,#F57C00)', '📋',
               'Worksheets', pending > 0 ? pending + ' pending' : 'All done!', pending > 0 ? '!' : ''),
    actionTile('lessons.html', 'linear-gradient(145deg,#2E7D32,#388E3C)', '▶️',
               'Lessons', 'Watch and learn', '')
  ];
  if (ctx.P.show.weeklyChallenge) {
    tiles.push(actionTile('weekly-quiz.html', 'linear-gradient(145deg,#6A1B9A,#7B1FA2)', '🏅',
               'Weekly challenge', 'Puzzles and quizzes', ''));
  }
  return '<div class="section-title">Quick actions</div>' +
         '<div class="actions-grid" style="margin-bottom:14px;">' + tiles.join('') + '</div>';
}

// Younger children get fewer, larger choices — a menu of six is a
// menu of none at five years old.
function simpleActionsBlock(ctx) {
  var pending = ctx.stats.homeworkPending || 0;
  return '<div class="section-title">What do you want to do?</div>' +
    '<div class="actions-grid" style="margin-bottom:14px;">' +
      actionTile(practiceHref(ctx), 'linear-gradient(145deg,#1976D2,#42A5F5)', '⚡',
                 'Play maths!', ctx.subject === 'vedic' ? 'Vedic methods' : 'Flash cards', '+10 ⚡') +
      actionTile('worksheets.html', 'linear-gradient(145deg,#E65100,#FF8A50)', '📋',
                 'My worksheet', pending > 0 ? pending + ' waiting!' : 'All done! 🎉', pending > 0 ? '!' : '') +
      actionTile('lessons.html', 'linear-gradient(145deg,#2E7D32,#66BB6A)', '▶️',
                 'Watch videos', 'Learn new things', '') +
    '</div>';
}

/* ── Sticker book ─────────────────────────────────────────────
   Filled asynchronously by fillStickerBook() from the child's
   real collection. It used to be a fixed row of emoji that
   looked identical for every child.
   ─────────────────────────────────────────────────────────── */
function stickerBlock(ctx) {
  return '<div id="stickerBookSlot">' +
    '<div class="sticker-card"><div class="sticker-header">' +
    '<div class="sticker-title">🎁 My sticker book</div></div>' +
    '<div class="sticker-hint">Loading your stickers…</div></div>' +
  '</div>';
}

async function fillStickerBook(studentId) {
  var slot = document.getElementById('stickerBookSlot');
  if (!slot || typeof loadStickers !== 'function') return;
  try {
    var rows = await loadStickers(studentId);
    slot.innerHTML = renderStickerBook(rows);
  } catch (e) {
    slot.innerHTML = '';
  }
}

/* ── Badges ──────────────────────────────────────────────── */
function badgeBlock(ctx) {
  return '<div class="section-title">My badges</div>' +
         '<div class="badges-row">' + renderBadges(ctx.stats.badges) + '</div>' +
         getBadgeHint(ctx.stats.badges);
}

/* ── Level progress ───────────────────────────────────────────
   Shows what the curriculum actually says about this level.
   The previous version displayed invented percentages —
   "Small friends addition 82%" for every student regardless of
   what they had done.
   ─────────────────────────────────────────────────────────── */
function levelBlock(ctx) {
  /* The level names and focus below are the Abacus curriculum's. A
     Vedic child was shown "Level 2 — Rising Star" and an Abacus focus. */
  var vedic = ctx.subject === 'vedic';
  var row   = (!vedic && typeof LEVELS !== 'undefined') ? LEVELS['L' + ctx.level] : null;
  var focus = row && row.core_focus ? row.core_focus : '';

  var done  = ctx.stats.worksheetsCompleted || 0;
  var total = ctx.stats.worksheetsTotal || 0;
  var pct   = total > 0 ? Math.round(done / total * 100) : 0;

  return '<div class="section-title">' + (vedic ? 'Vedic Maths — Level ' + ctx.level
                                          : 'Level ' + ctx.level + ' — ' + levelName(ctx.level)) + '</div>' +
    '<div class="progress-card">' +
      (focus ? '<div style="font-size:.8rem;color:var(--text2);line-height:1.6;margin-bottom:10px;">' +
               focus + '</div>' : '') +
      (total > 0
        ? '<div class="progress-item">' +
            '<div class="progress-icon">📋</div>' +
            '<div class="progress-label">Worksheets completed</div>' +
            '<div class="progress-bar-wrap"><div class="progress-bar-fill" style="width:' + pct +
              '%;background:var(--green)"></div></div>' +
            '<div class="progress-pct">' + done + '/' + total + '</div>' +
          '</div>'
        : '<div style="font-size:.8rem;color:var(--text3);">Your teacher has not set any worksheets yet.</div>') +
    '</div>';
}

/* ── Leaderboard — Champions only ─────────────────────────── */
function leaderboardBlock(ctx) {
  return '<div class="section-title">Batch leaderboard — this week</div>' +
         '<div class="lb-card">' + renderLeaderboard(ctx.stats.leaderboard, ctx.uid) + '</div>';
}

/* ── Mascot ──────────────────────────────────────────────── */
function mascotBlock(ctx) {
  var m = ctx.P.mascot;
  return '<div class="mascot-card">' +
    '<div class="mascot-em">' + m.emoji + '</div>' +
    '<div>' +
      '<div class="mascot-name">' + m.name + ' says…</div>' +
      '<div class="mascot-msg">"' +
        getMascotMessage(ctx.streak, ctx.xpPct, ctx.stats.streakInSession) + '"</div>' +
    '</div>' +
  '</div>';
}

/* ============================================================
   Shared helpers — unchanged
   ============================================================ */

const BADGE_DEFS = [
  { key: 'speed_star',    emoji: '⭐', name: 'Speed star'    },
  { key: 'perfect_score', emoji: '🎯', name: 'Perfect!'      },
  { key: 'streak_5',      emoji: '🔥', name: '5-day fire'    },
  { key: 'streak_7',      emoji: '🥇', name: '7-day legend'  },
  { key: 'streak_30',     emoji: '🌟', name: '30-day star'   },
  { key: 'puzzle_pro',    emoji: '🧩', name: 'Puzzle pro'    },
  { key: 'top_batch',     emoji: '🏆', name: 'Top of batch'  },
  { key: 'abacus_ninja',  emoji: '🥷', name: 'Abacus ninja'  },
  { key: 'first_login',   emoji: '🎉', name: 'First login!'  },
];

function renderBadges(earned) {
  const earnedKeys = new Set((earned||[]).map(b => b.badge_type || b.type || b.key));
  const earnedDefs = BADGE_DEFS.filter(b =>  earnedKeys.has(b.key));
  const lockedDefs = BADGE_DEFS.filter(b => !earnedKeys.has(b.key)).slice(0, 3);
  const all = [...earnedDefs, ...lockedDefs];

  if (!all.length) return '<div style="font-size:.82rem;color:var(--text3);padding:8px;">Complete activities to earn your first badge!</div>';

  return all.map(b => {
    const isEarned = earnedKeys.has(b.key);
    return `<div class="badge-item ${isEarned ? 'earned' : 'locked'}">
      <div class="badge-emoji">${b.emoji}</div>
      <div class="badge-name">${b.name}</div>
    </div>`;
  }).join('');
}

function getBadgeHint(earned) {
  const earnedKeys = new Set((earned||[]).map(b => b.badge_type || b.type || b.key));
  const next = BADGE_DEFS.find(b => !earnedKeys.has(b.key));
  if (!next) return '<div class="badge-hint">🏆 You have earned all badges! Incredible!</div>';
  const hints = {
    speed_star:    'Answer 10 questions in a row with speed to earn <strong>Speed star</strong>!',
    perfect_score: 'Get 100% on any worksheet to earn <strong>Perfect!</strong>',
    streak_5:      'Login 5 days in a row to earn <strong>5-day fire</strong>!',
    streak_7:      'Login 7 days in a row to earn <strong>7-day legend</strong>!',
    puzzle_pro:    'Solve 5 puzzles to earn <strong>Puzzle pro</strong>!',
    top_batch:     'Reach #1 on the batch leaderboard to earn <strong>Top of batch</strong>!',
    abacus_ninja:  'Complete Level 8 to become an <strong>Abacus ninja</strong>!',
    first_login:   'Just login to earn your first badge!',
  };
  return `<div class="badge-hint">👉 ${hints[next.key] || 'Keep practising to earn more badges!'}</div>`;
}

const RANK_ICONS = ['🥇','🥈','🥉','4','5'];
function renderLeaderboard(lb, myId) {
  if (!lb?.length) return '<div style="padding:12px;text-align:center;color:var(--text3);font-size:.82rem;">Complete activities this week to appear on the leaderboard!</div>';
  const myRank = lb.findIndex(l => l.id === myId);
  const top = lb.slice(0, 5);
  return top.map((l, i) => {
    const isMe = l.id === myId;
    const gap  = i === 0 ? '' : `<div style="font-size:.68rem;color:var(--text3);">${top[0].xp - l.xp} XP behind #1</div>`;
    return `<div class="lb-item ${isMe ? 'lb-you' : ''}">
      <div class="lb-rank">${RANK_ICONS[i]||i+1}</div>
      <div class="lb-name" style="${i===0?'color:var(--orange-dk)':isMe?'color:var(--blue-dk)':'color:var(--text2)'}">${l.name}${isMe?' (you!)':''}</div>
      <div>
        <div class="lb-xp">${l.xp.toLocaleString('en-IN')} XP</div>
        ${!isMe && i > 0 ? gap : ''}
      </div>
    </div>`;
  }).join('') + (myRank > -1 ? `<div class="lb-hint">💪 ${myRank === 0 ? "You're #1 this week! 🏆 Defend your spot!" : `${lb[0].xp - lb[myRank].xp} XP behind #1 — keep going!`}</div>` : '');
}

function getMascotMessage(streak, xpPct, streakInSession=0) {
  if (xpPct >= 90) return "You are SO close to filling the power bar! Just one more session! ✨";
  if (streak >= 5) return `${streak} days in a row — you are AMAZING! Keep going, superstar! 🌟`;
  if (streak === 0) return "I missed you! Come on, let's do some maths magic together today! 🎉";
  return "Just 2 more right answers and the PUZZLE door opens! You can do it! 🚪✨";
}


/* ── THE ROAD TO THE CERTIFICATE ──────────────────────────────
   Three gates, all three needed: every worksheet done, enough
   practice, and a pass on the level test. The logic already
   existed in curriculum.js and was tested, but nothing showed it
   to a child — so nobody could see how close they were.
   ─────────────────────────────────────────────────────────── */
async function fillLevelJourney(studentId, level, group) {
  var slot = document.getElementById('levelJourneySlot');
  if (!slot || typeof levelProgress !== 'function') return;

  var p;
  try { p = await levelProgress(studentId, level); }
  catch (e) { slot.innerHTML = ''; return; }

  var tiny = group === 'tiny';

  function gate(done, icon, label, detail) {
    return '<div style="display:flex;align-items:center;gap:10px;padding:9px 0;' +
             (done ? '' : 'opacity:.65;') + '">' +
             '<div style="width:26px;height:26px;border-radius:50%;flex-shrink:0;' +
               'display:flex;align-items:center;justify-content:center;font-size:.8rem;' +
               'background:' + (done ? '#2E7D32' : '#E4E7F2') + ';color:' + (done ? '#fff' : '#888') + ';">' +
               (done ? '✓' : icon) + '</div>' +
             '<div style="flex:1;min-width:0;">' +
               '<div style="font-size:.85rem;font-weight:800;color:var(--text1);">' + label + '</div>' +
               '<div style="font-size:.74rem;color:var(--text3);">' + detail + '</div>' +
             '</div>' +
           '</div>';
  }

  var body =
    gate(p.worksheets.complete, '1',
         tiny ? 'Finish your worksheets' : 'All worksheets done',
         p.worksheets.total ? p.worksheets.done + ' of ' + p.worksheets.total
                            : 'None set yet') +
    gate(p.practice.complete, '2',
         tiny ? 'Lots of practice' : 'Enough practice',
         p.practice.done + ' of ' + p.practice.required + ' sessions') +
    gate(p.test.passed, '3',
         tiny ? 'Pass the big test' : 'Pass the level test',
         !p.test.exists      ? 'Your teacher has not set it yet'
         : !p.test.attempted ? 'Not attempted — you need ' + p.test.passMark + '%'
         : p.test.score + '% (need ' + p.test.passMark + '%)');

  var headline = p.alreadyCompleted
    ? '🎓 Level complete!'
    : (tiny ? '🌟 How to finish this level' : '🎯 Road to your certificate');

  var footer = p.alreadyCompleted
    ? '<div style="background:#E8F5E9;border-radius:10px;padding:10px 12px;margin-top:8px;' +
        'font-size:.8rem;font-weight:800;color:#1B5E20;">Certificate ' +
        (p.certificateNumber || 'issued') + ' — well done!</div>'
    : '<div style="background:' + (p.canComplete ? '#FFF8E1' : '#F0F4FF') + ';border-radius:10px;' +
        'padding:10px 12px;margin-top:8px;font-size:.8rem;font-weight:800;color:' +
        (p.canComplete ? '#E65100' : '#1565C0') + ';">' +
        (typeof nextStepFor === 'function' ? nextStepFor(p) : '') + '</div>';

  slot.innerHTML =
    '<div class="section-title">' + headline + '</div>' +
    '<div class="progress-card" style="padding:6px 14px 14px;">' + body + footer + '</div>';
}


/* ── THE JOURNEY MAP ──────────────────────────────────────────
   The whole programme as a path, and the current level opened up
   into the concepts it teaches. Both come from the curriculum, so
   when Megha moves a concept from Introduced to Practised, a
   child sees it move.
   ─────────────────────────────────────────────────────────── */
async function fillJourneyMap(studentId, level, group) {
  var slot = document.getElementById('journeyMapSlot');
  if (!slot || typeof allLevels !== 'function') return;

  var levels, done, concepts;
  try {
    levels   = await allLevels();
    done     = await completedLevels(studentId);
    concepts = await levelConcepts(level);
  } catch (e) { slot.innerHTML = ''; return; }
  if (!levels.length) { slot.innerHTML = ''; return; }

  var P        = profileFor(group);
  var tiny     = group === 'tiny';
  var hereCode = 'L' + level;
  var hereIx   = levels.findIndex(function (l) { return l.level_code === hereCode; });
  if (hereIx < 0) hereIx = 0;

  // A five-year-old staring at eight grey circles reads it as "you have
  // barely started". Younger children see a window around where they are;
  // older ones, who can hold the whole programme in mind, see all of it.
  var shown = levels, offset = 0;
  if (tiny) {
    offset = Math.max(0, hereIx - 1);
    shown  = levels.slice(offset, offset + 4);
  }

  var dotSize = tiny ? 52 : 38;

  var steps = shown.map(function (lv, i) {
    var absIx  = offset + i;
    var isDone = !!done[lv.level_code];
    var isHere = lv.level_code === hereCode;
    var ahead  = absIx > hereIx;
    var num    = lv.level_code.replace('L', '');

    var bg   = isDone ? '#2E7D32' : isHere ? '#1565C0' : '#EDF0F7';
    var fg   = (isDone || isHere) ? '#fff' : '#A8B0BF';
    var ring = isHere ? 'box-shadow:0 0 0 5px rgba(21,101,192,.16);' : '';
    var face = isDone ? '✓' : ahead ? '🔒' : num;

    // Short label. The full name lived only in a title attribute,
    // which a touchscreen never shows.
    var name = (lv.level_name || '').split(/[\s\u2014-]/)[0];

    return '<div style="display:flex;flex-direction:column;align-items:center;gap:5px;' +
             'flex-shrink:0;width:' + (dotSize + 22) + 'px;scroll-snap-align:center;">' +
             '<div style="width:' + dotSize + 'px;height:' + dotSize + 'px;border-radius:50%;' +
               'background:' + bg + ';color:' + fg + ';' + ring +
               'display:flex;align-items:center;justify-content:center;font-weight:900;' +
               'font-size:' + (isHere ? (tiny ? '1.3' : '1') : (tiny ? '1.05' : '.85')) + 'rem;">' +
               face + '</div>' +
             '<div style="font-size:.62rem;font-weight:900;letter-spacing:.2px;' +
               'color:' + (isHere ? '#1565C0' : isDone ? '#2E7D32' : '#A8B0BF') + ';' +
               'text-align:center;line-height:1.15;">L' + num +
               (name ? '<br><span style="font-weight:700;opacity:.85;">' + name + '</span>' : '') +
             '</div>' +
           '</div>';
  }).join('<div style="flex:0 0 14px;height:3px;border-radius:2px;background:#E4E7F2;' +
          'margin-top:' + (dotSize / 2 - 1) + 'px;"></div>');

  var moreAhead = tiny && (offset + shown.length) < levels.length
    ? '<div style="flex-shrink:0;align-self:center;margin-top:-14px;font-size:.68rem;' +
      'font-weight:800;color:#A8B0BF;padding-left:6px;">+' +
      (levels.length - offset - shown.length) + ' more</div>'
    : '';

  // ── the concepts inside this level ──
  var conceptRows = concepts.length
    ? concepts.map(function (cc) {
        var s = conceptStanding(cc.status);
        var colour = s.tone === 'done' ? '#2E7D32' : s.tone === 'now' ? '#1565C0' : '#A8B0BF';
        var bgRow  = s.tone === 'now' ? 'background:#F0F5FF;' : '';
        return '<div style="display:flex;align-items:center;gap:9px;padding:8px 10px;' +
                 'border-radius:9px;' + bgRow + (s.tone === 'next' ? 'opacity:.55;' : '') + '">' +
                 '<span style="color:' + colour + ';font-weight:900;width:15px;flex-shrink:0;">' + s.mark + '</span>' +
                 '<span style="flex:1;min-width:0;font-size:.85rem;font-weight:800;color:var(--text1);">' +
                   cc.name + '</span>' +
                 '<span style="font-size:.7rem;font-weight:800;color:' + colour + ';flex-shrink:0;">' +
                   s.label + '</span>' +
               '</div>';
      }).join('')
    : '<div style="font-size:.8rem;color:var(--text3);padding:8px 2px;">' +
      'Your teacher has not mapped this level\'s topics yet.</div>';

  var levelRow = levels[hereIx] || {};
  var mastered = concepts.filter(function (cc) { return cc.status === 'M'; }).length;
  var pct      = concepts.length ? Math.round(mastered / concepts.length * 100) : 0;

  slot.innerHTML =
    '<div class="section-title">' + (tiny ? '🗺️ My maths adventure' : '🗺️ Your journey') + '</div>' +
    '<div class="progress-card" style="padding:16px 0 14px;overflow:hidden;">' +

      // Scrollable, so nine levels never squash on a narrow phone
      '<div id="journeyTrack" style="display:flex;align-items:flex-start;' +
        'overflow-x:auto;scroll-snap-type:x proximity;padding:0 14px 6px;' +
        '-webkit-overflow-scrolling:touch;scrollbar-width:none;">' +
        steps + moreAhead +
      '</div>' +

      '<div style="border-top:1.5px solid var(--border);margin:10px 14px 12px;"></div>' +

      '<div style="padding:0 14px;">' +
        '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:8px;">' +
          '<div style="font-size:.92rem;font-weight:900;color:var(--text1);">' +
            'Level ' + level + (levelRow.level_name ? ' — ' + levelRow.level_name : '') + '</div>' +
          (concepts.length ? '<div style="font-size:.72rem;font-weight:900;color:#1565C0;flex-shrink:0;">' +
                             pct + '%</div>' : '') +
        '</div>' +
        (concepts.length
          ? '<div style="height:7px;background:#EDF0F7;border-radius:20px;overflow:hidden;margin:7px 0 10px;">' +
            '<div style="height:100%;width:' + pct + '%;border-radius:20px;' +
            'background:linear-gradient(90deg,#2E7D32,#66BB6A);transition:width .8s;"></div></div>' +
            '<div style="font-size:.72rem;color:var(--text3);margin-bottom:4px;">' +
            mastered + ' of ' + concepts.length + ' topics mastered</div>'
          : '<div style="height:6px;"></div>') +
        conceptRows +
      '</div>' +
    '</div>';

  // Bring the current level into view rather than leaving a child
  // scrolled to L0 with no idea where they are
  var track = document.getElementById('journeyTrack');
  if (track) {
    var hereEl = track.children[(hereIx - offset) * 2];
    if (hereEl && hereEl.offsetLeft !== undefined) {
      track.scrollLeft = Math.max(0, hereEl.offsetLeft - track.clientWidth / 2 + hereEl.offsetWidth / 2);
    }
  }
}


/* ── Which subject is this dashboard showing? ──────────────────
   Everything on it was written for Abacus: the Practice tile went to
   Abacus practice, the level came from the Abacus level on the
   profile, and the championship looked only for Abacus. A child
   enrolled only in Vedic saw an Abacus dashboard. */
function dashSubject() {
  return (typeof Programs !== 'undefined' && Programs.loaded && Programs.loaded())
    ? Programs.current() : 'abacus';
}

function dashLevel(profile) {
  var subj = dashSubject();
  if (subj !== 'abacus' && typeof Programs !== 'undefined') {
    var lv = Programs.levelIn(subj);
    if (lv !== null && lv !== undefined) return lv;
  }
  return profile.current_level ?? 0;
}

function practiceHref(ctx) {
  return ctx.subject === 'vedic' ? 'vedic-practice.html' : 'practice.html';
}
