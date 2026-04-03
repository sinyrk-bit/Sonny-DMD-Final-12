const socket = io();
let state = null;
let lastNoticeId = null;
let oracleModalOpen = false;
let interactionModalOpen = false;

const q = s => document.querySelector(s);
const suitLabel = {
  sword:'Schwert', map:'Karte', key:'Schlüssel', chest:'Truhe', cannon:'Kanone',
  anchor:'Anker', hook:'Haken', oracle:'Orakel', kraken:'Kraken', mermaid:'Meerjungfrau', special:'Spezial'
};
const artPath = suit => '/assets/cards/' + suit + '.png';

function miniCard(card) {
  return `<div class="mini" title="${suitLabel[card.suit]} ${card.value}" style="background-image:url(${artPath(card.suit)})">${card.value}</div>`;
}

function cardHTML(card, extra = '') {
  return `
    <div class="card" data-cardid="${card.id}" ${extra}>
      <img class="cardBgImg" src="${artPath(card.suit)}" alt="${suitLabel[card.suit]}">
      <div class="cardOverlay">
        <div class="cardTop compactTop"><span class="cardValue">${card.value}</span></div>
        <div class="cardBottom">${suitLabel[card.suit]}</div>
      </div>
    </div>`;
}

function traitCardHTML(trait, action = '') {
  if (!trait) return '';
  return `
    <div class="traitCard" ${action}>
      <div class="traitMetaWrap">
        <img class="traitImg" src="${trait.image}" alt="${trait.name}">
        <div class="traitMeta">
          <div class="traitName">${trait.name}</div>
          <div class="traitSuit">${trait.suit ? (suitLabel[trait.suit] || trait.suit) : 'Spezial'}</div>
          <div class="traitDesc">${trait.description}</div>
        </div>
      </div>
    </div>`;
}

function setInvite(id) {
  const url = window.location.origin + '/?room=' + id;
  q('#inviteBox').innerHTML = `Einladungslink: <a href="${url}" target="_blank">${url}</a>`;
}

function showToast(text) {
  if (!text) return;
  const el = q('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 4200);
}

function renderDiscard() {
  q('#discardCount').textContent = state.discardCount;
}

function renderPlayers() {
  const me = state.players.find(p => p.id === state.you);
  const others = state.players.filter(p => p.id !== state.you);

  q('#opponents').innerHTML = others.map(p => {
    const topCards = Object.values(p.bankTop || {}).filter(Boolean).map(c => miniCard(c)).join('');
    return `
      <div class="playerCard ${p.index === state.turn && state.state === 'live' ? 'active' : ''}">
        <div class="playerTop">
          <img class="avatar" src="${p.avatar}">
          <div>
            <div class="name">${p.index === state.turn && state.state === 'live' ? '👉 ' : ''}${p.name}</div>
            <div class="small">${p.connected ? 'Verbunden' : 'Offline'}</div>
          </div>
          <div class="score">${p.score}</div>
        </div>
        ${p.trait ? `
        <div class="trait inlineTrait">
          <img src="${p.trait.image}" class="traitThumb" alt="${p.trait.name}">
          <div><b>${p.trait.name}</b><br>${p.trait.description}</div>
        </div>` : '<div class="trait">Noch kein Trait</div>'}
        <div class="bankPreview">${topCards}</div>
      </div>`;
  }).join('');

  if (!me) {
    q('#mePanel').innerHTML = '<div class="small">Du bist noch keinem Raum beigetreten.</div>';
    return;
  }

  const stacks = Object.entries(me.bank)
    .filter(([, cards]) => cards && cards.length)
    .map(([suit, cards]) => `<div class="bankStack"><h4>${suitLabel[suit]} × ${cards.length}</h4><div class="stackCards">${cards.map(miniCard).join('')}</div></div>`)
    .join('');

  q('#mePanel').innerHTML = `
    <div class="meHeader">
      <img class="avatar" src="${me.avatar}">
      <div>
        <div class="meName">${me.index === state.turn && state.state === 'live' ? '👉 ' : ''}${me.name}</div>
        <div class="small">Deine Bank • ${me.bankTotalCards} Karten</div>
      </div>
      <button class="tinyBtn" id="openAvatarBtnInline">Avatar</button>
      <div class="meScore">${me.score} Punkte</div>
    </div>
    ${me.trait ? `<div class="trait meTrait inlineTrait"><img src="${me.trait.image}" class="traitThumb" alt="${me.trait.name}"><div><b>${me.trait.name}</b><br>${me.trait.description}</div></div>` : ''}
    <div class="myBanks">${stacks || '<div class="notice">Noch keine gebankten Karten.</div>'}</div>`;
}

function openInteractionModal(title, hint, innerHtml, buttonHtml = '', closable = false) {
  interactionModalOpen = true;
  q('#interactionTitle').textContent = title;
  q('#interactionHint').textContent = hint || '';
  q('#interactionChoices').innerHTML = innerHtml || '';
  q('#interactionButtons').innerHTML = buttonHtml || '';
  q('#interactionCloseBtn').style.display = closable ? 'inline-flex' : 'none';
  q('#interactionOverlay').classList.add('show');
}

function closeInteractionModal() {
  interactionModalOpen = false;
  q('#interactionOverlay').classList.remove('show');
  q('#interactionChoices').innerHTML = '';
  q('#interactionButtons').innerHTML = '';
}

function renderChoices() {
  let pendingText = 'Ziehe Karten, aber buste nicht.';
  const p = state.pending;

  if (!p) {
    closeInteractionModal();
    if (state.forcedAddsRemaining > 0) pendingText = `Kraken aktiv: noch ${state.forcedAddsRemaining} zusätzliche Karte(n).`;
    q('#pendingInfo').innerHTML = pendingText;
    return;
  }

  if (p.type === 'oracleDecision') {
    pendingText = 'Orakel aktiv: Triff deine Entscheidung im Popup.';
    closeInteractionModal();
  }
  if (p.type === 'kraken') {
    pendingText = `Kraken aktiv: noch ${p.remaining} zusätzliche Karte(n) in die Auslage bringen.`;
    closeInteractionModal();
  }
  if (p.type === 'mapChoice') {
    pendingText = 'Karte: Wähle 1 Karte aus dem Ablagestapel.';
    openInteractionModal('Ablagestapel', pendingText, `<div class="choiceGrid popupChoiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="map" data-card="${c.id}"`)).join('')}</div>`);
  }
  if (p.type === 'hookChoice') {
    pendingText = `Haken: Wähle ${p.picksLeft} oberste Karte(n) aus deiner Bank.`;
    openInteractionModal('Haken', pendingText, `<div class="choiceGrid popupChoiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="hook" data-suit="${c.suit}"`)).join('')}</div>`);
  }
  if (p.type === 'cannonChoice') {
    pendingText = p.selfOnly ? 'Fehlzündung: Wähle 1 oberste Karte aus deiner eigenen Bank.' : 'Kanone: Wähle 1 gegnerische oberste Karte.';
    openInteractionModal('Kanone', pendingText, `<div class="choiceGrid popupChoiceGrid">${(p.options || []).map(o => `<div class="popupChoiceWrap"><div class="popupChoiceOwner">${o.ownerName}</div>${cardHTML(o.card, `data-action="cannon" data-owner="${o.ownerId}" data-suit="${o.suit}"`)}</div>`).join('')}</div>`);
  }
  if (p.type === 'swordChoice') {
    pendingText = 'Schwert: Wähle 1 gegnerische oberste Karte zum Stehlen.';
    openInteractionModal('Schwert', pendingText, `<div class="choiceGrid popupChoiceGrid">${(p.options || []).map(o => `<div class="popupChoiceWrap"><div class="popupChoiceOwner">${o.ownerName}</div>${cardHTML(o.card, `data-action="sword" data-owner="${o.ownerId}" data-suit="${o.suit}"`)}</div>`).join('')}</div>`);
  }
  if (p.type === 'mermaidChoice') {
    pendingText = 'Meerjungfrau: Wähle 1 Karte in der Auslage zum erneuten Aktivieren.';
    openInteractionModal('Meerjungfrau', pendingText, `<div class="choiceGrid popupChoiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="mermaid" data-card="${c.id}"`)).join('')}</div>`);
  }
  if (p.type === 'plundererChoice') {
    pendingText = `Plünderer: Wähle einen Gegner für ${p.bonusCount} Bonuskarte(n).`;
    openInteractionModal('Plünderer', pendingText, '', `<div class="simpleChoiceList">${(p.options || []).map(o => `<button class="choiceBtn" data-action="plunderer" data-player="${o.id}"><img class="avatar smallAvatar" src="${o.avatar}"> ${o.name}</button>`).join('')}</div>`);
  }

  q('#pendingInfo').innerHTML = pendingText;
}

function renderTraitOverlay() {
  q('#traitGrid').innerHTML = state.players.map(p => `
    <div class="traitPlayerPanel">
      <div class="playerTop"><img class="avatar" src="${p.avatar}"><div><div class="name">${p.name}</div><div class="small">${p.score} Punkte</div></div></div>
      ${p.trait ? traitCardHTML(p.trait) : '<div class="notice">Noch kein Trait gewählt.</div>'}
    </div>`).join('');
}

function renderTraitPick() {
  const choices = state.traitChoices || [];
  q('#pickTraitOverlay').classList.toggle('show', state.state === 'trait_select' && choices.length > 0);
  q('#traitPickGrid').innerHTML = choices.map(t => traitCardHTML(t, `data-action="choose-trait" data-trait="${t.id}"`)).join('');
}

function renderDavyPick() {
  const isOpen = state.pending?.type === 'davyTargetChoice';
  q('#davyOverlay').classList.toggle('show', !!isOpen);
  q('#davyList').innerHTML = isOpen ? state.pending.options.map(p => `<button class="choiceBtn" data-action="davy" data-player="${p.id}"><img class="avatar smallAvatar" src="${p.avatar}"> ${p.name}</button>`).join('') : '';
}

function render() {
  if (!state) return;
  q('#roomId').textContent = state.id || '-';
  q('#status').textContent = state.state === 'lobby' ? 'Lobby' : state.state === 'trait_select' ? 'Traits wählen' : state.state === 'live' ? 'Läuft' : 'Beendet';
  q('#deckCount').textContent = state.deckCount;
  q('#rulesetLabel').textContent = state.settings?.ruleset === 'mermaid' ? 'Meerjungfrau' : 'Original';
  q('#traitPoolLabel').textContent = state.settings?.traitPool === 'official' ? 'Offiziell' : state.settings?.traitPool === 'custom' ? 'Varianten' : 'Gemischt';
  renderDiscard();
  if (state.id) setInvite(state.id);

  q('#rulesetSelect').value = state.settings?.ruleset || 'classic';
  q('#traitPoolSelect').value = state.settings?.traitPool || 'merged';

  renderPlayers();
  q('#playArea').innerHTML = state.playArea.map(c => cardHTML(c)).join('');
  q('#chat').innerHTML = state.chat.map(m => `<p class="chatMsg"><b>${m.name}:</b> ${m.text}</p>`).join('');
  q('#log').innerHTML = state.log.map(m => `<p class="logMsg">${m}</p>`).join('');
  q('#chat').scrollTop = q('#chat').scrollHeight;
  q('#log').scrollTop = q('#log').scrollHeight;
  renderChoices();
  renderTraitOverlay();
  renderTraitPick();
  renderDavyPick();

  const me = state.players.find(p => p.id === state.you);
  if (me) q('#name').value = me.name;

  const isHost = state.hostSocketId === state.you;
  const current = state.players[state.turn];
  const isMyTurn = current && current.id === state.you;
  q('#startBtn').disabled = !(isHost && (state.state === 'lobby' || state.state === 'ended') && state.players.length >= 2);
  q('#newGameBtn').style.display = state.state === 'ended' && isHost ? 'inline-flex' : 'none';
  q('#drawBtn').disabled = !(isMyTurn && state.state === 'live' && !state.pending && !oracleModalOpen && !interactionModalOpen);
  q('#bankBtn').disabled = !(isMyTurn && state.state === 'live' && state.playArea.length > 0 && (!state.pending || !state.pending.required) && (state.forcedAddsRemaining || 0) === 0 && !oracleModalOpen && !interactionModalOpen);
  q('#rulesetSelect').disabled = !(isHost && state.state === 'lobby');
  q('#traitPoolSelect').disabled = !(isHost && state.state === 'lobby');
  document.body.classList.toggle('setupOnly', !state.id || state.state === 'lobby');
  document.body.classList.toggle('ingameView', !!state.id && state.state !== 'lobby');
  const avatarBtn = q('#openAvatarBtnInline');
  if (avatarBtn) avatarBtn.onclick = () => q('#avatarOverlay').classList.add('show');
  renderAvatarPicker();

  const latestNotice = state.notifications?.[state.notifications.length - 1];
  if (latestNotice && latestNotice.id !== lastNoticeId) {
    lastNoticeId = latestNotice.id;
    showToast(latestNotice.text);
  }

  q('#winScreen').classList.toggle('show', state.state === 'ended' && !!state.winner);
  if (state.state === 'ended' && state.winner) {
    q('#winnerName').textContent = state.winner.name;
    q('#winnerScore').textContent = state.winner.score;
    q('#rank').innerHTML = state.winnerTable.map((r, i) => `<div class="rankRow"><span>#${i + 1} ${r.name}</span><b>${r.score} Punkte</b></div>`).join('');
  }
}

function renderAvatarPicker() {
  const options = state?.avatarOptions || [];
  const me = state?.players?.find(p => p.id === state.you);
  q('#avatarGrid').innerHTML = options.map(o => `
    <button class="avatarChoice ${me?.avatar === o.avatar ? 'active' : ''}" data-action="avatar" data-avatar="${o.key}">
      <img src="${o.avatar}" alt="${o.key}">
      <span>${o.key}</span>
    </button>`).join('');
}

function showOraclePopup(cards) {
  oracleModalOpen = true;
  q('#oracleCards').innerHTML = cards.map(cardHTML).join('');
  q('#oracleOverlay').classList.add('show');
  render();
}

function closeOraclePopup() {
  oracleModalOpen = false;
  q('#oracleOverlay').classList.remove('show');
  q('#oracleCards').innerHTML = '';
  render();
}

function getName() { return q('#name').value.trim() || 'Pirate'; }

q('#createBtn').onclick = () => socket.emit('createRoom', { name: getName() });
q('#joinBtn').onclick = () => socket.emit('joinRoom', { roomId: q('#roomCode').value.trim().toUpperCase(), name: getName() });
q('#renameBtn').onclick = () => socket.emit('renamePlayer', { name: getName() });
q('#startBtn').onclick = () => socket.emit(state?.state === 'ended' ? 'restartGame' : 'startGame');
q('#newGameBtn').onclick = () => socket.emit('restartGame');
q('#drawBtn').onclick = () => { q('#sDraw').play().catch(() => {}); socket.emit('drawCard'); };
q('#bankBtn').onclick = () => { q('#sBank').play().catch(() => {}); socket.emit('bankCards'); };
q('#sendChatBtn').onclick = () => {
  const text = q('#chatInput').value.trim();
  if (!text) return;
  socket.emit('chat', { text });
  q('#chatInput').value = '';
};
q('#showTraitsBtn').onclick = () => q('#traitOverlay').classList.add('show');
q('#closeTraitOverlay').onclick = () => q('#traitOverlay').classList.remove('show');
q('#closeTraitOverlayBottom').onclick = () => q('#traitOverlay').classList.remove('show');
q('#interactionCloseBtn').onclick = () => closeInteractionModal();
q('#openAvatarBtn').onclick = () => q('#avatarOverlay').classList.add('show');
q('#closeAvatarOverlay').onclick = () => q('#avatarOverlay').classList.remove('show');
q('#rulesetSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#rulesetSelect').value, traitPool: q('#traitPoolSelect').value });
q('#traitPoolSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#rulesetSelect').value, traitPool: q('#traitPoolSelect').value });
q('#oracleContinueBtn').onclick = () => { closeOraclePopup(); socket.emit('oracleContinue'); };
q('#oracleBankBtn').onclick = () => { closeOraclePopup(); socket.emit('oracleBank'); };
q('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') q('#sendChatBtn').click(); });
q('#name').addEventListener('keydown', e => { if (e.key === 'Enter') q('#renameBtn').click(); });

document.addEventListener('click', e => {
  const node = e.target.closest('[data-action]');
  if (!node) return;
  const action = node.dataset.action;
  if (action === 'map') socket.emit('chooseMap', { cardId: node.dataset.card });
  if (action === 'hook') socket.emit('chooseHook', { suit: node.dataset.suit });
  if (action === 'cannon') socket.emit('chooseCannon', { ownerId: node.dataset.owner, suit: node.dataset.suit });
  if (action === 'sword') socket.emit('chooseSword', { ownerId: node.dataset.owner, suit: node.dataset.suit });
  if (action === 'mermaid') socket.emit('chooseMermaid', { cardId: node.dataset.card });
  if (action === 'plunderer') socket.emit('choosePlunderer', { playerId: node.dataset.player });
  if (action === 'choose-trait') socket.emit('chooseTrait', { traitId: node.dataset.trait });
  if (action === 'davy') socket.emit('chooseDavyTarget', { playerId: node.dataset.player });
  if (action === 'avatar') { socket.emit('setAvatar', { avatarKey: node.dataset.avatar }); q('#avatarOverlay').classList.remove('show'); }
});

socket.on('state', s => { state = s; render(); });
socket.on('oraclePopup', payload => showOraclePopup(payload.cards || []));
socket.on('errorMessage', msg => alert(msg));

const params = new URLSearchParams(location.search);
const roomFromUrl = params.get('room');
if (roomFromUrl) q('#roomCode').value = roomFromUrl.toUpperCase();
