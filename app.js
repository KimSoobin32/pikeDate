(() => {
  'use strict';

  const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];
  // 0: 가능(O), 1: 조율가능(△), 2: 불가(X)
  const STATE_OK = 0;
  const STATE_MAYBE = 1;
  const STATE_NO = 2;

  // 터치 순환: O -> X -> △ -> O
  function nextState(s) {
    if (s === STATE_OK) return STATE_NO;
    if (s === STATE_NO) return STATE_MAYBE;
    return STATE_OK;
  }

  function stateLabel(s) {
    if (s === STATE_OK) return 'O';
    if (s === STATE_MAYBE) return '△';
    return 'X';
  }

  function stateClass(s) {
    if (s === STATE_OK) return 'state-ok';
    if (s === STATE_MAYBE) return 'state-maybe';
    return 'state-no';
  }

  function slotScore(s) {
    if (s === STATE_OK) return 2;
    if (s === STATE_MAYBE) return 1;
    return -10;
  }

  // GA4 퍼널 이벤트 전송 헬퍼
  function trackEvent(eventName, params = {}) {
    if (typeof window.gtag === 'function') {
      window.gtag('event', eventName, params);
    }
  }

  // Supabase 설정
  const SUPABASE_URL = 'https://vikiofysiwszunpymzgi.supabase.co';
  const SUPABASE_ANON_KEY = 'sb_publishable_2HHYBHY3FdYo64gy1diR9A_N5YFk5ry';
  const supabaseClient =
    window.supabase && SUPABASE_URL.startsWith('https://')
      ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
      : null;

  // 앱 상태
  let state = {
    view: 'create', // 'create' | 'vote' | 'result'
    roomId: null, // 6자리 랜덤 코드 (예: a8k2p9)
    title: '',
    target: 4,
    dates: [], // ['2026-12-30', ...]
    startHour: 10,
    endHour: 22,
    deadline: null, // epoch ms or null
    deadlineLabel: '설정 안 함',
    participants: [], // [{ name: '지민', slots: '00210...', memo: '' }]
  };
  let countdownTimer = null;

  // 현재 투표 중인 임시 데이터 (key: `${dateStr}_${hour}`)
  let draftSlots = {};
  let dragState = {
    active: false,
    paintValue: STATE_NO,
    pointerId: null,
  };

  // DOM 참조
  const el = {
    btnBack: document.getElementById('btnBack'),
    headerBadge: document.getElementById('headerBadge'),
    headerTitle: document.getElementById('headerTitle'),
    btnNewRoom: document.getElementById('btnNewRoom'),
    btnDeleteMyVote: document.getElementById('btnDeleteMyVote'),

    viewLoading: document.getElementById('viewLoading'),
    viewCreate: document.getElementById('viewCreate'),
    viewVote: document.getElementById('viewVote'),
    viewResult: document.getElementById('viewResult'),

    meetingTitle: document.getElementById('meetingTitle'),
    targetGroup: document.getElementById('targetGroup'),
    targetHint: document.getElementById('targetHint'),
    selectedDateCount: document.getElementById('selectedDateCount'),
    btnResetDates: document.getElementById('btnResetDates'),
    btnPrevMonth: document.getElementById('btnPrevMonth'),
    btnNextMonth: document.getElementById('btnNextMonth'),
    calMonthTitle: document.getElementById('calMonthTitle'),
    calendarGrid: document.getElementById('calendarGrid'),
    timeToggle: document.getElementById('timeToggle'),
    timePanel: document.getElementById('timePanel'),
    timeRangeSummary: document.getElementById('timeRangeSummary'),
    startHour: document.getElementById('startHour'),
    endHour: document.getElementById('endHour'),
    deadlineGroup: document.getElementById('deadlineGroup'),
    deadlineHint: document.getElementById('deadlineHint'),
    btnCreateRoom: document.getElementById('btnCreateRoom'),

    voteDeadlineBanner: document.getElementById('voteDeadlineBanner'),
    participantName: document.getElementById('participantName'),
    existingNamesRow: document.getElementById('existingNamesRow'),
    participantMemo: document.getElementById('participantMemo'),
    memoCount: document.getElementById('memoCount'),
    presetAllOk: document.getElementById('presetAllOk'),
    presetWeekdayBusy: document.getElementById('presetWeekdayBusy'),
    presetLunchOnly: document.getElementById('presetLunchOnly'),
    voteGrid: document.getElementById('voteGrid'),
    btnSubmitVote: document.getElementById('btnSubmitVote'),

    resultDeadlineBanner: document.getElementById('resultDeadlineBanner'),
    resultMeetingTitle: document.getElementById('resultMeetingTitle'),
    statusCountText: document.getElementById('statusCountText'),
    completeBadge: document.getElementById('completeBadge'),
    completeMsg: document.getElementById('completeMsg'),
    progressFill: document.getElementById('progressFill'),
    participantBadges: document.getElementById('participantBadges'),
    participantComments: document.getElementById('participantComments'),
    topCards: document.getElementById('topCards'),
    heatmapGrid: document.getElementById('heatmapGrid'),
    btnAddMySchedule: document.getElementById('btnAddMySchedule'),
    btnShareLink: document.getElementById('btnShareLink'),

    sheetBackdrop: document.getElementById('sheetBackdrop'),
    detailSheet: document.getElementById('detailSheet'),
    sheetTitle: document.getElementById('sheetTitle'),
    sheetScore: document.getElementById('sheetScore'),
    sheetBody: document.getElementById('sheetBody'),
    btnCloseSheet: document.getElementById('btnCloseSheet'),

    toast: document.getElementById('toast'),
  };

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.add('hidden');
    }, 2200);
  }

  // 날짜 유틸
  function toDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function parseDateStr(str) {
    const [y, m, d] = str.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  function formatKoDate(str) {
    const d = parseDateStr(str);
    return `${d.getMonth() + 1}월 ${d.getDate()}일(${DOW_KO[d.getDay()]})`;
  }

  function formatHour(h) {
    return `${String(h).padStart(2, '0')}:00`;
  }

  function getHours() {
    const arr = [];
    for (let h = state.startHour; h < state.endHour; h++) arr.push(h);
    return arr;
  }

  function isWeekend(str) {
    const day = parseDateStr(str).getDay();
    return day === 0 || day === 6;
  }

  // 6자리 랜덤 영문/숫자 ID 생성 (예: a8k2p9)
  function generateRoomId() {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let id = '';
    const arr = new Uint8Array(6);
    crypto.getRandomValues(arr);
    for (let i = 0; i < 6; i++) {
      id += chars[arr[i] % chars.length];
    }
    return id;
  }

  function buildRoomPayload() {
    return {
      title: state.title,
      target: state.target,
      dates: state.dates,
      startHour: state.startHour,
      endHour: state.endHour,
      deadline: state.deadline,
      deadlineLabel: state.deadlineLabel,
      participants: state.participants,
    };
  }

  async function createRoomInDB() {
    if (!supabaseClient) {
      showToast('app.js에 Supabase URL과 Anon Key를 입력해 주세요');
      return false;
    }
    const id = generateRoomId();
    const { error } = await supabaseClient.from('rooms').insert({
      id,
      data: buildRoomPayload(),
    });
    if (error) {
      console.error('Supabase insert error:', error);
      showToast('방 생성에 실패했어요. 잠시 후 다시 시도해 주세요');
      return false;
    }
    state.roomId = id;
    syncUrl();
    return true;
  }

  async function loadRoomFromDB(roomId) {
    if (!supabaseClient) {
      showToast('app.js에 Supabase URL과 Anon Key를 입력해 주세요');
      return null;
    }
    const { data: row, error } = await supabaseClient
      .from('rooms')
      .select('id, data')
      .eq('id', roomId)
      .single();

    if (error || !row || !row.data) {
      console.error('Supabase select error:', error);
      return null;
    }
    const d = row.data;
    return {
      roomId: row.id,
      title: String(d.title || '우리 모임'),
      target: Number(d.target || 4),
      dates: Array.isArray(d.dates) ? d.dates.sort() : [],
      startHour: Number(d.startHour ?? 10),
      endHour: Number(d.endHour ?? 22),
      deadline: d.deadline ? Number(d.deadline) : null,
      deadlineLabel: d.deadline
        ? String(d.deadlineLabel || formatDeadlineText(Number(d.deadline)))
        : '설정 안 함',
      participants: Array.isArray(d.participants)
        ? d.participants.map((p) => ({
            name: String(p.name || ''),
            slots: String(p.slots || ''),
            memo: String(p.memo || '').slice(0, 20),
          }))
        : [],
    };
  }

  async function upsertParticipantInDB(name, slots, memo) {
    if (!supabaseClient || !state.roomId) {
      showToast('app.js에 Supabase URL과 Anon Key를 입력해 주세요');
      return { ok: false, isEdit: false };
    }
    const { data: row, error: fetchError } = await supabaseClient
      .from('rooms')
      .select('data')
      .eq('id', state.roomId)
      .single();

    if (fetchError || !row) {
      console.error('Supabase fetch error:', fetchError);
      showToast('기존 방 데이터를 불러오지 못했어요');
      return { ok: false, isEdit: false };
    }

    const latest = row.data || buildRoomPayload();
    const participants = Array.isArray(latest.participants)
      ? [...latest.participants]
      : [];
    const existingIdx = participants.findIndex((p) => p.name === name);
    const isEdit = existingIdx >= 0;
    const maxTarget = Number(latest.target ?? state.target);
    if (!isEdit && maxTarget < 6 && participants.length >= maxTarget) {
      showToast(`목표 인원(${maxTarget}명)이 모두 참여했어요! 기존 이름 수정만 가능합니다`);
      return { ok: false, isEdit: false };
    }
    if (isEdit) {
      participants[existingIdx] = { name, slots, memo };
    } else {
      participants.push({ name, slots, memo });
    }

    const updatedData = { ...latest, participants };
    const { error: updateError } = await supabaseClient
      .from('rooms')
      .update({ data: updatedData })
      .eq('id', state.roomId);

    if (updateError) {
      console.error('Supabase update error:', updateError);
      showToast('일정 저장에 실패했어요. 다시 시도해 주세요');
      return { ok: false, isEdit: false };
    }

    state.participants = participants;
    return { ok: true, isEdit };
  }

  async function deleteParticipantInDB(name) {
    if (!supabaseClient || !state.roomId) {
      showToast('app.js에 Supabase URL과 Anon Key를 입력해 주세요');
      return false;
    }
    const { data: row, error: fetchError } = await supabaseClient
      .from('rooms')
      .select('data')
      .eq('id', state.roomId)
      .single();

    if (fetchError || !row) {
      console.error('Supabase fetch error:', fetchError);
      showToast('기존 방 데이터를 불러오지 못했어요');
      return false;
    }

    const latest = row.data || buildRoomPayload();
    const participants = (
      Array.isArray(latest.participants) ? latest.participants : []
    ).filter((p) => p.name !== name);
    const updatedData = { ...latest, participants };
    const { error: updateError } = await supabaseClient
      .from('rooms')
      .update({ data: updatedData })
      .eq('id', state.roomId);

    if (updateError) {
      console.error('Supabase delete update error:', updateError);
      showToast('응답 삭제에 실패했어요. 다시 시도해 주세요');
      return false;
    }

    state.participants = participants;
    return true;
  }

  function syncUrl() {
    if (!state.roomId) return;
    const url = `${window.location.pathname}?id=${state.roomId}`;
    window.history.replaceState(null, '', url);
  }

  function formatDeadlineText(ts) {
    const d = new Date(ts);
    const m = d.getMonth() + 1;
    const day = d.getDate();
    const h = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${m}월 ${day}일 ${h}:${min}`;
  }

  function updateCountdownBanners() {
    const banners = [el.voteDeadlineBanner, el.resultDeadlineBanner];
    if (!state.deadline) {
      banners.forEach((b) => b.classList.add('hidden'));
      return;
    }
    const diff = state.deadline - Date.now();
    banners.forEach((b) => {
      b.classList.remove('hidden');
      if (diff <= 0) {
        b.classList.add('closed');
        b.textContent = '🔒 투표가 마감되었습니다';
      } else {
        b.classList.remove('closed');
        const totalSec = Math.floor(diff / 1000);
        const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
        const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
        const s = String(totalSec % 60).padStart(2, '0');
        b.textContent = `⏰ 투표 마감까지 ${h}시간 ${m}분 ${s}초 남았어요!`;
      }
    });
  }

  function startCountdownLoop() {
    clearInterval(countdownTimer);
    updateCountdownBanners();
    if (state.deadline) {
      countdownTimer = setInterval(updateCountdownBanners, 1000);
    }
  }

  function updateOgTitle() {
    if (!state.title) return;
    const dynamicTitle = `[${state.title}] 일정 투표하기`;
    document.title = dynamicTitle;
    const ogTitleEl = document.querySelector('meta[property="og:title"]');
    if (ogTitleEl) ogTitleEl.setAttribute('content', `📅 ${dynamicTitle}`);
  }

  function syncUrl() {
    if (!state.roomId) return;
    const url = `${window.location.pathname}?id=${state.roomId}`;
    window.history.replaceState(null, '', url);
  }

  const STORAGE_KEY = 'pickdate_my_names_v1';

  function getRoomKey() {
    return `${state.title}|${state.dates.join(',')}|${state.startHour}|${state.endHour}`;
  }

  function getSavedMyName() {
    try {
      const map = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return map[getRoomKey()] || null;
    } catch {
      return null;
    }
  }

  function saveMyName(name) {
    try {
      const map = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      if (name) map[getRoomKey()] = name;
      else delete map[getRoomKey()];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    } catch {
      // ignore storage errors
    }
  }

  function loadParticipantIntoDraft(name) {
    const p = state.participants.find((item) => item.name === name);
    if (!p) return false;
    const hours = getHours();
    draftSlots = {};
    state.dates.forEach((d, di) => {
      hours.forEach((h, hi) => {
        draftSlots[`${d}_${h}`] = getParticipantState(p, di, hi, hours.length);
      });
    });
    el.participantName.value = p.name;
    el.participantMemo.value = p.memo || '';
    el.memoCount.textContent = String((p.memo || '').length);
    updateVoteEditUI(p.name);
    renderVoteGrid();
    showToast('기존 일정을 불러왔습니다. 수정 후 저장해 주세요');
    return true;
  }

  function updateVoteEditUI(currentName) {
    const exists = Boolean(
      currentName && state.participants.some((p) => p.name === currentName),
    );
    el.btnDeleteMyVote.classList.toggle('hidden', !exists);
    el.btnSubmitVote.textContent = exists
      ? '내 일정 수정하고 결과 보기'
      : '내 일정 등록하고 결과 보기';
  }

  function renderExistingNameChips() {
    if (state.participants.length === 0) {
      el.existingNamesRow.classList.add('hidden');
      el.existingNamesRow.innerHTML = '';
      return;
    }
    el.existingNamesRow.classList.remove('hidden');
    const current = el.participantName.value.trim();
    el.existingNamesRow.innerHTML =
      '<span class="existing-names-label">수정할 이름:</span>';
    state.participants.forEach((p) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className =
        'existing-name-chip' + (p.name === current ? ' active' : '');
      chip.textContent = p.name;
      chip.addEventListener('click', () => {
        loadParticipantIntoDraft(p.name);
        renderExistingNameChips();
      });
      el.existingNamesRow.appendChild(chip);
    });
  }

  // 뷰 전환
  function setView(viewName, editName = null) {
    state.view = viewName;
    el.viewLoading.classList.toggle('active', viewName === 'loading');
    el.viewCreate.classList.toggle('active', viewName === 'create');
    el.viewVote.classList.toggle('active', viewName === 'vote');
    el.viewResult.classList.toggle('active', viewName === 'result');

    if (viewName === 'loading') {
      el.btnBack.classList.add('hidden');
      el.btnNewRoom.classList.add('hidden');
      el.btnDeleteMyVote.classList.add('hidden');
      el.headerBadge.classList.remove('hidden');
      el.headerTitle.textContent = '일정 매칭기';
    } else if (viewName === 'create') {
      el.btnBack.classList.add('hidden');
      el.btnNewRoom.classList.add('hidden');
      el.btnDeleteMyVote.classList.add('hidden');
      el.headerBadge.classList.remove('hidden');
      el.headerTitle.textContent = '일정 매칭기';
    } else if (viewName === 'vote') {
      el.btnBack.classList.remove('hidden');
      el.btnNewRoom.classList.add('hidden');
      el.headerBadge.classList.add('hidden');
      el.headerTitle.textContent = state.title || '내 일정 체크';
      if (editName && loadParticipantIntoDraft(editName)) {
        // 기존 일정 복원 완료
      } else {
        el.participantName.value = '';
        el.participantMemo.value = '';
        el.memoCount.textContent = '0';
        initDraftSlots();
        updateVoteEditUI('');
        renderVoteGrid();
      }
      renderExistingNameChips();
      startCountdownLoop();
    } else if (viewName === 'result') {
      el.btnBack.classList.add('hidden');
      el.btnNewRoom.classList.remove('hidden');
      el.btnDeleteMyVote.classList.add('hidden');
      el.headerBadge.classList.add('hidden');
      el.headerTitle.textContent = state.title || '결과 대시보드';
      renderResultDashboard();
      startCountdownLoop();
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // [1. 방 만들기] 시간 셀렉트 초기화
  function initTimeSelects() {
    el.startHour.innerHTML = '';
    el.endHour.innerHTML = '';
    for (let h = 6; h <= 23; h++) {
      const opt = document.createElement('option');
      opt.value = h;
      opt.textContent = formatHour(h);
      if (h === state.startHour) opt.selected = true;
      el.startHour.appendChild(opt);
    }
    for (let h = 7; h <= 24; h++) {
      const opt = document.createElement('option');
      opt.value = h;
      opt.textContent = formatHour(h);
      if (h === state.endHour) opt.selected = true;
      el.endHour.appendChild(opt);
    }
    updateTimeSummary();
  }

  function updateTimeSummary() {
    el.timeRangeSummary.textContent = `${formatHour(state.startHour)} ~ ${formatHour(state.endHour)} (1시간 단위)`;
  }

  // 달력 현재 표시 연/월
  const todayInit = new Date();
  let calYear = todayInit.getFullYear();
  let calMonth = todayInit.getMonth(); // 0-11

  // [1. 방 만들기] 월별 달력 렌더링 (오늘 이후 자유 선택, 최대 5일)
  function renderCalendar() {
    el.calendarGrid.innerHTML = '';
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    el.calMonthTitle.textContent = `${calYear}년 ${calMonth + 1}월`;
    const isCurrentMonth =
      calYear === today.getFullYear() && calMonth === today.getMonth();
    el.btnPrevMonth.disabled = isCurrentMonth;

    const firstDay = new Date(calYear, calMonth, 1);
    const startDow = firstDay.getDay();
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

    for (let i = 0; i < startDow; i++) {
      const empty = document.createElement('div');
      empty.className = 'cal-day empty';
      el.calendarGrid.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(calYear, calMonth, day);
      d.setHours(0, 0, 0, 0);
      const dateStr = toDateStr(d);
      const dow = d.getDay();
      const isPast = d.getTime() < today.getTime();
      const isToday = d.getTime() === today.getTime();

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cal-day';
      if (isPast) {
        btn.classList.add('past');
        btn.disabled = true;
      } else {
        if (dow === 0) btn.classList.add('sun');
        if (dow === 6) btn.classList.add('sat');
        if (state.dates.includes(dateStr)) btn.classList.add('selected');
      }

      const numSpan = document.createElement('span');
      numSpan.textContent = day;
      btn.appendChild(numSpan);

      if (isToday) {
        const tag = document.createElement('span');
        tag.className = 'cal-today-tag';
        tag.textContent = '오늘';
        btn.appendChild(tag);
      }

      if (!isPast) {
        btn.dataset.date = dateStr;
      }

      el.calendarGrid.appendChild(btn);
    }

    el.selectedDateCount.textContent = state.dates.length;
  }

  // 달력 드래그 선택/해제
  const calDrag = { active: false, selectMode: true };

  function setDateSelected(dateStr, shouldSelect, btnEl) {
    const idx = state.dates.indexOf(dateStr);
    if (shouldSelect && idx < 0) {
      state.dates.push(dateStr);
      state.dates.sort();
      if (btnEl) btnEl.classList.add('selected');
      el.selectedDateCount.textContent = state.dates.length;
    } else if (!shouldSelect && idx >= 0) {
      state.dates.splice(idx, 1);
      if (btnEl) btnEl.classList.remove('selected');
      el.selectedDateCount.textContent = state.dates.length;
    }
  }

  el.calendarGrid.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.cal-day[data-date]');
    if (!btn) return;
    e.preventDefault();
    const dateStr = btn.dataset.date;
    calDrag.active = true;
    calDrag.selectMode = !state.dates.includes(dateStr);
    setDateSelected(dateStr, calDrag.selectMode, btn);
  });

  window.addEventListener('pointermove', (e) => {
    if (!calDrag.active) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target) return;
    const btn = target.closest('#calendarGrid .cal-day[data-date]');
    if (!btn) return;
    setDateSelected(btn.dataset.date, calDrag.selectMode, btn);
  });

  window.addEventListener('pointerup', () => { calDrag.active = false; });
  window.addEventListener('pointercancel', () => { calDrag.active = false; });

  el.btnResetDates.addEventListener('click', () => {
    if (state.dates.length === 0) return;
    state.dates = [];
    renderCalendar();
    showToast('선택한 날짜를 모두 초기화했어요');
  });

  el.btnPrevMonth.addEventListener('click', () => {
    const today = new Date();
    if (calYear === today.getFullYear() && calMonth === today.getMonth()) return;
    calMonth -= 1;
    if (calMonth < 0) {
      calMonth = 11;
      calYear -= 1;
    }
    renderCalendar();
  });

  el.btnNextMonth.addEventListener('click', () => {
    calMonth += 1;
    if (calMonth > 11) {
      calMonth = 0;
      calYear += 1;
    }
    renderCalendar();
  });

  // [2. 내 일정 체크] 기본 전체 가능(O)으로 채우기
  function initDraftSlots() {
    draftSlots = {};
    const hours = getHours();
    state.dates.forEach((d) => {
      hours.forEach((h) => {
        draftSlots[`${d}_${h}`] = STATE_OK;
      });
    });
  }

  function renderVoteGrid() {
    const dates = state.dates;
    const hours = getHours();
    const grid = el.voteGrid;
    grid.innerHTML = '';
    grid.style.gridTemplateColumns = `44px repeat(${dates.length}, minmax(52px, 1fr))`;

    // 좌상단 코너
    const corner = document.createElement('div');
    corner.className = 'grid-corner';
    grid.appendChild(corner);

    // 날짜 헤더
    dates.forEach((dateStr) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const head = document.createElement('div');
      head.className = 'grid-date-head';
      if (dow === 0) head.classList.add('sun');
      if (dow === 6) head.classList.add('sat');
      head.innerHTML = `<span>${d.getMonth() + 1}/${d.getDate()}</span><span class="dow">${DOW_KO[dow]}</span>`;
      grid.appendChild(head);
    });

    // 시간 행
    hours.forEach((h) => {
      const label = document.createElement('div');
      label.className = 'grid-hour-label';
      label.textContent = `${h}시`;
      grid.appendChild(label);

      dates.forEach((dateStr) => {
        const key = `${dateStr}_${h}`;
        const val = draftSlots[key] ?? STATE_OK;
        const cell = document.createElement('div');
        cell.className = `slot-cell ${stateClass(val)}`;
        cell.dataset.key = key;
        cell.textContent = stateLabel(val);
        grid.appendChild(cell);
      });
    });
  }

  function applyCellState(cell, val) {
    const key = cell.dataset.key;
    draftSlots[key] = val;
    cell.className = `slot-cell ${stateClass(val)}`;
    cell.textContent = stateLabel(val);
  }

  // 드래그 페인팅 이벤트 (pointer events + touch-action: none)
  el.voteGrid.addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('.slot-cell');
    if (!cell) return;
    e.preventDefault();
    const key = cell.dataset.key;
    const current = draftSlots[key] ?? STATE_OK;
    const next = nextState(current);
    dragState.active = true;
    dragState.paintValue = next;
    dragState.pointerId = e.pointerId;
    applyCellState(cell, next);
    cell.classList.add('active-paint');
    setTimeout(() => cell.classList.remove('active-paint'), 100);
  });

  window.addEventListener('pointermove', (e) => {
    if (!dragState.active) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (!target) return;
    const cell = target.closest('#voteGrid .slot-cell');
    if (!cell) return;
    const key = cell.dataset.key;
    if (draftSlots[key] !== dragState.paintValue) {
      applyCellState(cell, dragState.paintValue);
    }
  });

  function endDrag() {
    dragState.active = false;
    dragState.pointerId = null;
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  // 스마트 프리셋
  el.presetAllOk.addEventListener('click', () => {
    initDraftSlots();
    renderVoteGrid();
    showToast('전체 가능(O)으로 초기화했어요');
  });

  el.presetWeekdayBusy.addEventListener('click', () => {
    const hours = getHours();
    state.dates.forEach((d) => {
      if (!isWeekend(d)) {
        hours.forEach((h) => {
          if (h >= 10 && h < 18) draftSlots[`${d}_${h}`] = STATE_NO;
        });
      }
    });
    renderVoteGrid();
    showToast('평일 낮(10~18시)을 불가로 바꿨어요');
  });

  el.presetLunchOnly.addEventListener('click', () => {
    const hours = getHours();
    state.dates.forEach((d) => {
      hours.forEach((h) => {
        draftSlots[`${d}_${h}`] = h >= 12 && h < 14 ? STATE_OK : STATE_NO;
      });
    });
    renderVoteGrid();
    showToast('점심시간(12~14시)만 가능으로 설정했어요');
  });

  // 내 일정 문자열 직렬화
  function serializeDraftSlots() {
    const hours = getHours();
    let str = '';
    state.dates.forEach((d) => {
      hours.forEach((h) => {
        str += String(draftSlots[`${d}_${h}`] ?? STATE_OK);
      });
    });
    return str;
  }

  function getParticipantState(participant, dateIdx, hourIdx, hoursLen) {
    const idx = dateIdx * hoursLen + hourIdx;
    const ch = participant.slots[idx];
    return ch === undefined ? STATE_OK : Number(ch);
  }

  // [3. 결과 대시보드] TOP 2 연속 황금 시간대 계산
  function computeSlotStats() {
    const hours = getHours();
    const dates = state.dates;
    const stats = []; // per date array of hour stats

    dates.forEach((dateStr, di) => {
      const daySlots = [];
      hours.forEach((h, hi) => {
        let score = 0;
        const ok = [];
        const maybe = [];
        const no = [];
        state.participants.forEach((p) => {
          const s = getParticipantState(p, di, hi, hours.length);
          score += slotScore(s);
          if (s === STATE_OK) ok.push(p.name);
          else if (s === STATE_MAYBE) maybe.push(p.name);
          else no.push(p.name);
        });
        daySlots.push({ dateStr, hour: h, score, ok, maybe, no });
      });
      stats.push(daySlots);
    });

    return stats;
  }

  function computeTopBlocks(stats) {
    const candidates = [];
    stats.forEach((daySlots) => {
      let i = 0;
      while (i < daySlots.length) {
        const cur = daySlots[i];
        // 연속 블록: 동일한 점수이거나, 둘 다 불가(0명 가능 & 음수 점수)가 아닌 경우
        let j = i;
        while (
          j + 1 < daySlots.length &&
          daySlots[j + 1].score === cur.score &&
          daySlots[j + 1].ok.length === cur.ok.length &&
          daySlots[j + 1].maybe.length === cur.maybe.length
        ) {
          j++;
        }
        candidates.push({
          dateStr: cur.dateStr,
          startHour: cur.hour,
          endHour: daySlots[j].hour + 1,
          duration: j - i + 1,
          score: cur.score,
          okCount: cur.ok.length,
          maybeCount: cur.maybe.length,
          noCount: cur.no.length,
        });
        i = j + 1;
      }
    });

    candidates.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.okCount !== a.okCount) return b.okCount - a.okCount;
      return b.duration - a.duration;
    });

    return candidates.slice(0, 2);
  }

  // .ics 파일 다운로드
  function downloadICS(block) {
    const [y, m, d] = block.dateStr.split('-');
    const pad = (n) => String(n).padStart(2, '0');
    const dtStart = `${y}${m}${d}T${pad(block.startHour)}0000`;
    const dtEnd = `${y}${m}${d}T${pad(block.endHour)}0000`;
    const summary = state.title || '모임 일정';
    const uid = `pickdate-${Date.now()}@local`;

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//3sCutScheduler//KO',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTART:${dtStart}`,
      `DTEND:${dtEnd}`,
      `SUMMARY:${summary}`,
      `DESCRIPTION:3초 컷 일정 매칭기로 확정된 약속 (${block.okCount}명 가능, ${block.maybeCount}명 조율가능)`,
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${summary.replace(/\s+/g, '_')}.ics`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    trackEvent('calendar_confirmed', {
      ok_count: block.okCount,
      maybe_count: block.maybeCount,
      duration_hours: block.duration,
    });
    showToast('캘린더 파일(.ics)을 저장했어요!');
  }

  // 결과 대시보드 렌더링
  function renderResultDashboard() {
    const count = state.participants.length;
    const target = state.target;
    const targetLabel = target >= 6 ? '6+' : String(target);
    const pct = Math.min(100, Math.round((count / target) * 100));

    el.resultMeetingTitle.textContent = state.title || '우리 모임';
    el.statusCountText.textContent = `현재 ${count} / ${targetLabel}명 참여 완료!`;
    el.progressFill.style.width = `${pct}%`;

    const isDone = count >= target;
    el.progressFill.classList.toggle('done', isDone);
    el.completeBadge.classList.toggle('hidden', !isDone);
    el.completeMsg.classList.toggle('hidden', !isDone);

    el.participantBadges.innerHTML = '';
    if (count === 0) {
      el.participantBadges.innerHTML =
        '<span class="sheet-empty">아직 참여한 사람이 없어요.</span>';
    } else {
      state.participants.forEach((p) => {
        const badge = document.createElement('button');
        badge.type = 'button';
        badge.className = 'p-badge';
        badge.innerHTML = `<span>${p.name}</span><span class="edit-icon">✎</span>`;
        badge.title = `${p.name}님 일정 수정하기`;
        badge.addEventListener('click', () => setView('vote', p.name));
        el.participantBadges.appendChild(badge);
      });
    }

    // 참여자 한 줄 코멘트 말풍선
    const withMemo = state.participants.filter((p) => p.memo && p.memo.trim());
    if (withMemo.length === 0) {
      el.participantComments.classList.add('hidden');
      el.participantComments.innerHTML = '';
    } else {
      el.participantComments.classList.remove('hidden');
      el.participantComments.innerHTML = '';
      withMemo.forEach((p) => {
        const bubble = document.createElement('div');
        bubble.className = 'comment-bubble';
        bubble.innerHTML = `<strong>${p.name}</strong><span>${p.memo}</span>`;
        el.participantComments.appendChild(bubble);
      });
    }

    const maxTarget = state.target;
    const isFull = maxTarget < 6 && count >= maxTarget;
    el.btnAddMySchedule.textContent = isFull
      ? '참여 마감 (내 이름 눌러 수정)'
      : '+ 내 일정 추가하기';
    el.btnAddMySchedule.disabled = isFull;

    const stats = computeSlotStats();
    const tops = count > 0 ? computeTopBlocks(stats) : [];

    // TOP 2 카드
    el.topCards.innerHTML = '';
    if (tops.length === 0) {
      el.topCards.innerHTML =
        '<div class="empty-top">첫 일정을 등록하면 황금 시간대를 자동으로 찾아드려요!</div>';
    } else {
      tops.forEach((blk, idx) => {
        const card = document.createElement('div');
        card.className = `top-card rank-${idx + 1}`;
        const medal = idx === 0 ? '🥇 1순위' : '🥈 2순위';
        const timeRange = `${formatHour(blk.startHour)}~${formatHour(blk.endHour)}`;

        card.innerHTML = `
          <div class="top-card-head">
            <span class="top-rank">${medal}</span>
            <span class="top-score-pill">${blk.score}점</span>
          </div>
          <div class="top-time">${formatKoDate(blk.dateStr)} ${timeRange}</div>
          <div class="top-meta">
            <span class="ok-txt">${blk.okCount}명 가능</span> ·
            <span class="maybe-txt">${blk.maybeCount}명 조율가능</span>
          </div>
        `;

        if (idx === 0) {
          const icsBtn = document.createElement('button');
          icsBtn.type = 'button';
          icsBtn.className = 'btn-ics';
          icsBtn.textContent = '📅 내 캘린더에 저장(.ics)';
          icsBtn.addEventListener('click', () => downloadICS(blk));
          card.appendChild(icsBtn);
        }

        el.topCards.appendChild(card);
      });
    }

    // 히트맵 렌더링
    renderHeatmap(stats);
  }

  function heatColorStyle(score, maxScore, noCount) {
    if (state.participants.length === 0) {
      return { bg: '#F1F5F9', color: '#94A3B8' };
    }
    if (noCount > 0 && score < 0) {
      return { bg: '#E2E8F0', color: '#64748B' };
    }
    const ratio = maxScore > 0 ? score / maxScore : 0;
    if (ratio >= 0.99) return { bg: '#059669', color: '#FFFFFF' };
    if (ratio >= 0.7) return { bg: '#34D399', color: '#064E3B' };
    if (ratio >= 0.4) return { bg: '#A7F3D0', color: '#065F46' };
    if (ratio > 0) return { bg: '#FDE68A', color: '#92400E' };
    return { bg: '#E2E8F0', color: '#64748B' };
  }

  function renderHeatmap(stats) {
    const dates = state.dates;
    const hours = getHours();
    const maxScore = Math.max(1, state.participants.length * 2);
    const grid = el.heatmapGrid;
    grid.innerHTML = '';
    grid.style.gridTemplateColumns = `44px repeat(${dates.length}, minmax(52px, 1fr))`;

    const corner = document.createElement('div');
    corner.className = 'grid-corner';
    grid.appendChild(corner);

    dates.forEach((dateStr) => {
      const d = parseDateStr(dateStr);
      const dow = d.getDay();
      const head = document.createElement('div');
      head.className = 'grid-date-head';
      if (dow === 0) head.classList.add('sun');
      if (dow === 6) head.classList.add('sat');
      head.innerHTML = `<span>${d.getMonth() + 1}/${d.getDate()}</span><span class="dow">${DOW_KO[dow]}</span>`;
      grid.appendChild(head);
    });

    hours.forEach((h, hi) => {
      const label = document.createElement('div');
      label.className = 'grid-hour-label';
      label.textContent = `${h}시`;
      grid.appendChild(label);

      dates.forEach((dateStr, di) => {
        const slot = stats[di][hi];
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'heat-cell';
        const style = heatColorStyle(slot.score, maxScore, slot.no.length);
        cell.style.backgroundColor = style.bg;
        cell.style.color = style.color;
        cell.textContent =
          state.participants.length > 0
            ? `${slot.ok.length}/${state.participants.length}`
            : '-';
        cell.addEventListener('click', () => openDetailSheet(slot));
        grid.appendChild(cell);
      });
    });
  }

  // 상세 바텀시트
  function openDetailSheet(slot) {
    el.sheetTitle.textContent = `${formatKoDate(slot.dateStr)} ${formatHour(slot.hour)} ~ ${formatHour(slot.hour + 1)}`;
    el.sheetScore.textContent = `종합 점수 ${slot.score}점`;

    const renderGroup = (label, cls, names) => {
      const pills = names.length
        ? names
            .map((n) => `<span class="sheet-name-pill ${cls}">${n}</span>`)
            .join('')
        : '<span class="sheet-empty">없음</span>';
      return `
        <div class="sheet-group">
          <div class="sheet-group-label ${cls}">${label} (${names.length}명)</div>
          <div class="sheet-names">${pills}</div>
        </div>
      `;
    };

    el.sheetBody.innerHTML =
      renderGroup('가능 (O)', 'ok', slot.ok) +
      renderGroup('조율가능 (△)', 'maybe', slot.maybe) +
      renderGroup('불가 (X)', 'no', slot.no);

    el.sheetBackdrop.classList.remove('hidden');
    el.detailSheet.classList.remove('hidden');
  }

  function closeDetailSheet() {
    el.sheetBackdrop.classList.add('hidden');
    el.detailSheet.classList.add('hidden');
  }

  el.btnCloseSheet.addEventListener('click', closeDetailSheet);
  el.sheetBackdrop.addEventListener('click', closeDetailSheet);

  // 공유 문구 복사
  async function copyShareText() {
    syncUrl();
    const url = window.location.href;
    const count = state.participants.length;
    const targetLabel = state.target >= 6 ? '6+' : String(state.target);
    const stats = computeSlotStats();
    const tops = count > 0 ? computeTopBlocks(stats) : [];
    const topStr = tops.length
      ? `${formatKoDate(tops[0].dateStr)} ${formatHour(tops[0].startHour)}`
      : '아직 집계 중';

    const deadlineLine = state.deadline
      ? `\n⏰ 마감: ${state.deadlineLabel || formatDeadlineText(state.deadline)}까지!`
      : '';
    const text =
      `📅 [${state.title || '우리 모임'}] 일정 투표 (현재 ${count}/${targetLabel}명 완료!)${deadlineLine}\n` +
      `🔥 현재 1위: ${topStr}\n` +
      `👉 3초 만에 안 되는 시간만 지우기: ${url}`;

    try {
      await navigator.clipboard.writeText(text);
      trackEvent('link_shared', {
        participant_count: count,
        has_deadline: Boolean(state.deadline),
      });
      showToast('단톡방 공유 문구와 링크를 복사했어요!');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      trackEvent('link_shared', {
        participant_count: count,
        has_deadline: Boolean(state.deadline),
      });
      showToast('단톡방 공유 문구와 링크를 복사했어요!');
    }
  }

  // 이벤트 바인딩
  el.targetGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    el.targetGroup
      .querySelectorAll('.chip')
      .forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    state.target = Number(btn.dataset.value);
    el.targetHint.textContent = btn.textContent;
  });

  el.timeToggle.addEventListener('click', () => {
    const expanded = el.timeToggle.getAttribute('aria-expanded') === 'true';
    el.timeToggle.setAttribute('aria-expanded', String(!expanded));
    el.timePanel.classList.toggle('hidden', expanded);
  });

  el.startHour.addEventListener('change', () => {
    const val = Number(el.startHour.value);
    if (val >= state.endHour) {
      state.endHour = Math.min(24, val + 1);
      el.endHour.value = state.endHour;
    }
    state.startHour = val;
    updateTimeSummary();
  });

  el.endHour.addEventListener('change', () => {
    const val = Number(el.endHour.value);
    if (val <= state.startHour) {
      state.startHour = Math.max(6, val - 1);
      el.startHour.value = state.startHour;
    }
    state.endHour = val;
    updateTimeSummary();
  });

  el.deadlineGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    el.deadlineGroup
      .querySelectorAll('.chip')
      .forEach((c) => c.classList.remove('active'));
    btn.classList.add('active');
    const mode = btn.dataset.deadline;
    const now = new Date();
    if (mode === '3h') {
      state.deadline = now.getTime() + 3 * 3600 * 1000;
      state.deadlineLabel = '3시간 뒤';
    } else if (mode === 'today22') {
      const t = new Date(now);
      t.setHours(22, 0, 0, 0);
      if (t.getTime() <= now.getTime()) t.setDate(t.getDate() + 1);
      state.deadline = t.getTime();
      state.deadlineLabel = '오늘 밤 10시';
    } else if (mode === 'tomorrow12') {
      const t = new Date(now);
      t.setDate(t.getDate() + 1);
      t.setHours(12, 0, 0, 0);
      state.deadline = t.getTime();
      state.deadlineLabel = '내일 낮 12시';
    } else {
      state.deadline = null;
      state.deadlineLabel = '설정 안 함';
    }
    el.deadlineHint.textContent = state.deadlineLabel;
  });

  el.participantMemo.addEventListener('input', () => {
    el.memoCount.textContent = String(el.participantMemo.value.length);
  });

  el.btnCreateRoom.addEventListener('click', async () => {
    const title = el.meetingTitle.value.trim();
    if (!title) {
      showToast('모임 이름을 입력해 주세요');
      el.meetingTitle.focus();
      return;
    }
    if (state.dates.length === 0) {
      showToast('후보 날짜를 1일 이상 선택해 주세요');
      return;
    }
    state.title = title;
    state.participants = [];
    el.btnCreateRoom.disabled = true;
    const saved = await createRoomInDB();
    el.btnCreateRoom.disabled = false;
    if (!saved) return;
    trackEvent('room_created', {
      target_count: state.target,
      date_count: state.dates.length,
      has_deadline: Boolean(state.deadline),
    });
    setView('vote');
  });

  el.btnBack.addEventListener('click', () => {
    if (state.participants.length > 0) setView('result');
    else setView('create');
  });

  el.btnNewRoom.addEventListener('click', () => {
    window.history.replaceState(null, '', window.location.pathname);
    state = {
      view: 'create',
      roomId: null,
      title: '',
      target: 4,
      dates: [],
      startHour: 10,
      endHour: 22,
      deadline: null,
      deadlineLabel: '설정 안 함',
      participants: [],
    };
    el.meetingTitle.value = '';
    el.participantName.value = '';
    el.participantMemo.value = '';
    el.memoCount.textContent = '0';
    renderCalendar();
    setView('create');
  });

  el.btnSubmitVote.addEventListener('click', async () => {
    const name = el.participantName.value.trim();
    if (!name) {
      showToast('이름을 입력해 주세요');
      el.participantName.focus();
      return;
    }
    const slots = serializeDraftSlots();
    const memo = el.participantMemo.value.trim().slice(0, 20);
    el.btnSubmitVote.disabled = true;
    const result = await upsertParticipantInDB(name, slots, memo);
    el.btnSubmitVote.disabled = false;
    if (!result.ok) return;

    showToast(
      result.isEdit
        ? `${name}님의 일정을 수정했어요!`
        : `${name}님의 일정이 등록되었어요!`,
    );
    trackEvent('schedule_submitted', {
      is_edit: result.isEdit,
      has_memo: Boolean(memo),
      participant_count: state.participants.length,
    });
    saveMyName(name);
    el.participantName.value = '';
    el.participantMemo.value = '';
    el.memoCount.textContent = '0';
    syncUrl();
    setView('result');
  });

  el.participantName.addEventListener('input', () => {
    const name = el.participantName.value.trim();
    updateVoteEditUI(name);
    renderExistingNameChips();
  });

  el.btnDeleteMyVote.addEventListener('click', async () => {
    const name = el.participantName.value.trim();
    if (!state.participants.some((p) => p.name === name)) return;
    el.btnDeleteMyVote.disabled = true;
    const ok = await deleteParticipantInDB(name);
    el.btnDeleteMyVote.disabled = false;
    if (!ok) return;

    if (getSavedMyName() === name) saveMyName(null);
    syncUrl();
    showToast(`${name}님의 응답을 삭제했어요`);
    setView('result');
  });

  el.btnAddMySchedule.addEventListener('click', () => {
    setView('vote');
  });

  el.btnShareLink.addEventListener('click', copyShareText);

  // 초기 진입: URL ?id=방코드로 Supabase DB에서 복원
  async function init() {
    initTimeSelects();
    renderCalendar();

    const params = new URLSearchParams(window.location.search);
    const roomId = params.get('id');
    if (roomId) {
      setView('loading');
      const restored = await loadRoomFromDB(roomId);
      if (restored) {
        state = { ...state, ...restored };
        updateOgTitle();
        setView('result');
        showToast('공유된 모임 일정을 불러왔어요');
        return;
      }
      showToast('존재하지 않는 모임 링크예요');
    }
    setView('create');
  }

  init();
})();
