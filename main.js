// Author: Mark Daniel G. Dacer

(function () {
  "use strict";

  const L = window.TongitsLogic;
  const AI = window.TongitsAI;

  const els = {};
  let game;
  let selected = new Set();
  let lastHandledEventId = 0;
  let botBusy = false;
  let aiThinkingIndex = null;
  let handGroupingEnabled = false;
  let feedbackTimer = null;

  const BOT_THINK_DELAY_MS = 1550;
  const BOT_DRAW_RESPONSE_DELAY_MS = 1200;
  const BOT_AFTER_ACTION_PAUSE_MS = 850;

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.enabled = false;
    }

    unlock() {
      if (!this.ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (!AudioContext) return;
        this.ctx = new AudioContext();
      }
      this.enabled = true;
      if (this.ctx.state === "suspended") this.ctx.resume();
    }

    tone(freq, duration, type, gainValue) {
      if (!this.enabled || !this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type || "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(gainValue || 0.06, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      osc.stop(this.ctx.currentTime + duration);
    }

    noise(duration, gainValue) {
      if (!this.enabled || !this.ctx) return;
      const sampleRate = this.ctx.sampleRate;
      const buffer = this.ctx.createBuffer(1, sampleRate * duration, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) data[i] = Math.random() * 2 - 1;
      const source = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(gainValue || 0.05, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
      source.buffer = buffer;
      source.connect(gain);
      gain.connect(this.ctx.destination);
      source.start();
      source.stop(this.ctx.currentTime + duration);
    }

    play(type) {
      if (!this.enabled || !this.ctx) return;
      if (type === "shuffle") this.noise(0.28, 0.035);
      else if (type === "deal") this.tone(420, 0.08, "triangle", 0.045);
      else if (type === "draw") this.tone(520, 0.08, "sine", 0.045);
      else if (type === "discard") this.tone(180, 0.07, "square", 0.035);
      else if (type === "meld" || type === "sapaw") {
        this.tone(560, 0.09, "triangle", 0.04);
        setTimeout(() => this.tone(760, 0.08, "triangle", 0.035), 70);
      } else if (type === "win") {
        this.tone(520, 0.12, "triangle", 0.045);
        setTimeout(() => this.tone(660, 0.14, "triangle", 0.045), 90);
        setTimeout(() => this.tone(880, 0.18, "triangle", 0.045), 190);
      } else if (type === "burn" || type === "invalid") {
        this.tone(120, 0.16, "sawtooth", 0.035);
      } else if (type === "fold" || type === "challenge" || type === "draw-call") {
        this.tone(320, 0.08, "triangle", 0.04);
      }
    }
  }

  const audio = new AudioEngine();

  function $(id) {
    return document.getElementById(id);
  }

  function cacheEls() {
    [
      "bot1-difficulty",
      "bot2-difficulty",
      "card-theme-select",
      "new-game-btn",
      "restart-round-btn",
      "rules-btn",
      "close-rules-btn",
      "rules-panel",
      "summary-panel",
      "summary-title",
      "summary-content",
      "next-round-btn",
      "stock-pile",
      "discard-pile",
      "stock-count",
      "discard-label",
      "turn-banner",
      "meld-board",
      "score-strip",
      "player-0",
      "player-1",
      "player-2",
      "draw-stock-btn",
      "take-discard-btn",
      "lay-meld-btn",
      "discard-btn",
      "tongits-btn",
      "draw-call-btn",
      "sort-hand-btn",
      "auto-group-btn",
      "draw-response",
      "draw-response-title",
      "draw-response-copy",
      "challenge-btn",
      "fold-btn",
      "game-log",
      "selected-readout",
      "feedback"
    ].forEach((id) => {
      els[id] = $(id);
    });
  }

  function applyCardTheme() {
    document.body.dataset.cardTheme = els["card-theme-select"].value;
  }

  function suitEntity(suit) {
    return {
      S: "&spades;",
      H: "&hearts;",
      D: "&diams;",
      C: "&clubs;"
    }[suit];
  }

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function renderCard(card, opts) {
    const options = opts || {};
    if (options.back) {
      return `<div class="card back ${options.small ? "small" : ""}" aria-label="Card back"></div>`;
    }
    const red = card.suit === "H" || card.suit === "D";
    const classes = [
      "card",
      options.small ? "small" : "",
      red ? "red" : "",
      selected.has(card.id) ? "selected" : ""
    ]
      .filter(Boolean)
      .join(" ");
    const attrs = [
      `data-card-id="${card.id}"`,
      options.selectable ? 'role="button" tabindex="0"' : "",
      options.draggable ? 'draggable="true"' : ""
    ]
      .filter(Boolean)
      .join(" ");
    const rank = L.cardLabel(card).replace(card.suit, "");
    return `<div class="${classes}" ${attrs} aria-label="${escapeHtml(L.cardLabel(card))}">
      <div class="card-rank">${rank}</div>
      <div class="card-suit">${suitEntity(card.suit)}</div>
      <div class="card-corner">${rank}</div>
    </div>`;
  }

  function renderHiddenGroup(group, index) {
    const title = group.type === "deadwood" ? "Deadwood" : `Hidden ${group.type}`;
    const points = L.cardsPointTotal(group.cards);
    const selectable = group.type !== "deadwood" && group.cards.length >= 3;
    const selectButton = selectable
      ? `<button class="mini-action hidden-group-select" type="button" data-group-index="${index}">Select</button>`
      : "";
    return `<section class="hidden-hand-group ${group.type}" data-group-index="${index}">
      <div class="hidden-group-title">
        <span>${escapeHtml(title)} - ${group.cards.length} card${group.cards.length === 1 ? "" : "s"} - ${points} pts</span>
        ${selectButton}
      </div>
      <div class="card-row">${group.cards.map((card) => renderCard(card, { selectable: true, draggable: true })).join("")}</div>
    </section>`;
  }

  function getHiddenHandGroups(player) {
    const best = L.bestDeadwood(player.hand);
    const used = new Set();
    const groups = best.melds.map((meld) => {
      meld.cards.forEach((card) => used.add(card.id));
      return {
        type: meld.type,
        cards: meld.cards
      };
    });

    const deadwood = player.hand.filter((card) => !used.has(card.id));
    if (deadwood.length) {
      groups.push({
        type: "deadwood",
        cards: L.sortCards(deadwood)
      });
    }
    return groups;
  }

  function getRequiredDiscardMeldGroups(player) {
    const requiredId = game.state.requiredDiscardCardId;
    if (!requiredId) return [];
    return game
      .getLegalMelds(player.index)
      .filter((meld) => meld.cards.some((card) => card.id === requiredId))
      .filter((meld) => meld.cards.filter((card) => card.id !== requiredId).length >= 2);
  }

  function renderRequiredDiscardMelds(player) {
    const groups = getRequiredDiscardMeldGroups(player);
    const requiredCard = player.hand.find((card) => card.id === game.state.requiredDiscardCardId);
    const requiredLabel = requiredCard ? L.cardLabel(requiredCard) : "the picked discard";
    const groupHtml = groups.length
      ? groups
          .map((meld, index) => `<section class="hidden-hand-group forced-discard ${meld.type}" data-required-group-index="${index}">
            <div class="hidden-group-title">
              <span>Required house - ${meld.type} - ${meld.cards.length} cards</span>
              <button class="mini-action required-meld-btn" type="button" data-group-index="${index}">Meld to Field</button>
            </div>
            <div class="card-row">${meld.cards.map((card) => renderCard(card, { selectable: true, draggable: true })).join("")}</div>
          </section>`)
          .join("")
      : `<p class="feedback">No legal required house found. Draw from discard should be blocked unless this exists.</p>`;

    return `<div class="hidden-hand-layout required-discard-layout">
      <div class="hidden-hand-note required">You took ${escapeHtml(requiredLabel)} from discard. Tongits rules require this card to make a new house and be exposed on the field now. It cannot stay hidden in hand.</div>
      <div class="hidden-hand-groups">${groupHtml}</div>
    </div>`;
  }

  function renderHumanHand(player) {
    if (game.state.phase === "mustMeldDiscard" && game.state.requiredDiscardCardId) {
      return renderRequiredDiscardMelds(player);
    }

    if (!handGroupingEnabled) {
      return `<div class="card-row hand-row">${player.hand.map((card) => renderCard(card, { selectable: true, draggable: true })).join("")}</div>`;
    }

    const groups = getHiddenHandGroups(player);
    const hiddenCount = groups.filter((group) => group.type !== "deadwood").length;
    const deadwood = L.bestDeadwood(player.hand).points;
    const groupHtml = groups.length
      ? groups.map(renderHiddenGroup).join("")
      : `<p class="player-meta">No cards in hand.</p>`;
    return `<div class="hidden-hand-layout">
      <div class="hidden-hand-note">Private hand grouping: ${hiddenCount} hidden meld${hiddenCount === 1 ? "" : "s"}, ${deadwood} deadwood points. Lay a meld to expose it and avoid sunog.</div>
      <div class="hidden-hand-groups">${groupHtml}</div>
    </div>`;
  }

  function setFeedback(message) {
    if (feedbackTimer) clearTimeout(feedbackTimer);
    els.feedback.textContent = message || "";
    if (message) {
      feedbackTimer = setTimeout(() => {
        els.feedback.textContent = "";
      }, 3600);
    }
  }

  function selectedCards() {
    return game.state.players[0].hand.filter((card) => selected.has(card.id));
  }

  function currentHumanCanAct() {
    return !game.state.roundOver && !game.state.pendingDraw && game.state.currentPlayerIndex === 0;
  }

  function handleResult(result, clearSelection) {
    if (!result || !result.ok) {
      setFeedback((result && result.error) || "That action is not legal right now.");
    } else if (clearSelection) {
      selected.clear();
      setFeedback("");
    }
    render();
  }

  function renderScoreStrip() {
    els["score-strip"].innerHTML = game.state.players
      .map((player) => `<span class="score-chip">${escapeHtml(player.name)}: ${player.score}</span>`)
      .join("");
  }

  function renderPlayer(index) {
    const player = game.state.players[index];
    const panel = els[`player-${index}`];
    const isHuman = index === 0;
    const isTurn = game.state.currentPlayerIndex === index && !game.state.roundOver;
    panel.className = `player-panel ${isHuman ? "human-panel" : "opponent-panel"} ${isTurn ? "current-turn" : ""}`;

    const badges = [];
    if (game.state.dealerIndex === index) badges.push(`<span class="badge">Dealer</span>`);
    if (isTurn) badges.push(`<span class="badge turn">Turn</span>`);
    badges.push(`<span class="badge ${player.opened ? "" : "warn"}">${player.opened ? "Open" : "Unopened"}</span>`);
    if (player.drawBlocked) badges.push(`<span class="badge warn">Draw blocked</span>`);
    if (player.burned) badges.push(`<span class="badge danger">Sunog</span>`);

    const deadwood = isHuman || game.state.roundOver ? L.bestDeadwood(player.hand).points : null;
    const meta = isHuman
      ? `Hand ${player.hand.length} cards - deadwood ${deadwood}`
      : `${player.difficulty} - ${AI.configFor(index, player.difficulty).personality.style} - ${player.hand.length} cards`;

    const handHtml = isHuman
      ? renderHumanHand(player)
      : `<div class="opponent-hand">${player.hand.map(() => renderCard(null, { back: true })).join("")}</div>`;

    panel.innerHTML = `
      <div class="player-head">
        <div>
          <div class="player-name">${escapeHtml(player.name)}</div>
          <div class="player-meta">${escapeHtml(meta)}</div>
        </div>
        <div class="badges">${badges.join("")}</div>
      </div>
      ${handHtml}
    `;
  }

  function renderPiles() {
    els["stock-count"].textContent = `${game.state.stock.length} card${game.state.stock.length === 1 ? "" : "s"}`;
    const top = game.state.discard[game.state.discard.length - 1];
    els["discard-pile"].classList.toggle("empty", !top);
    els["discard-pile"].innerHTML = top ? renderCard(top) : "";
    els["discard-label"].textContent = top ? L.cardLabel(top) : "Empty";
  }

  function renderTurnBanner() {
    if (game.state.roundOver) {
      const summary = game.state.roundSummary;
      els["turn-banner"].textContent = summary ? `Round over: ${summary.winnerName} by ${summary.reasonLabel}` : "Round over";
      return;
    }

    if (game.state.pendingDraw) {
      const caller = game.state.players[game.state.pendingDraw.callerIndex].name;
      const responder = game.getCurrentDrawResponder();
      if (responder !== null && aiThinkingIndex === responder) {
        els["turn-banner"].textContent = `${game.state.players[responder].name} is thinking about the Draw call...`;
        return;
      }
      els["turn-banner"].textContent =
        responder === null ? `${caller}'s Draw is resolving.` : `${caller} called Draw. ${game.state.players[responder].name} must answer.`;
      return;
    }

    const player = game.state.players[game.state.currentPlayerIndex];
    if (aiThinkingIndex === player.index) {
      els["turn-banner"].textContent = `${player.name} is thinking...`;
      return;
    }
    const phaseText = {
      dealerDiscard: "may expose melds, sapaw, call Tongits, or discard",
      awaitDraw: "must draw, or may call Draw if eligible",
      afterDraw: "may meld, sapaw, call Tongits, then discard",
      mustMeldDiscard: "must expose a meld containing the picked discard"
    }[game.state.phase] || game.state.phase;
    els["turn-banner"].textContent = `${player.name}: ${phaseText}.`;
  }

  function canHumanSapaw(meld) {
    if (!currentHumanCanAct()) return false;
    if (!["afterDraw", "dealerDiscard"].includes(game.state.phase)) return false;
    if (selected.size !== 1) return false;
    const card = selectedCards()[0];
    return Boolean(card && game.canLayOffCard(card, meld));
  }

  function renderMeldBoard() {
    els["meld-board"].innerHTML = game.state.players
      .map((player) => {
        const stacks = player.melds.length
          ? player.melds
              .map((meld) => {
                const sapawButton = canHumanSapaw(meld)
                  ? `<button class="mini-action sapaw-btn" type="button" data-owner="${player.index}" data-meld-id="${meld.id}">Sapaw</button>`
                  : "";
                return `<div class="meld-group" data-owner="${player.index}" data-meld-id="${meld.id}">
                  <div class="meld-title">
                    <span>${meld.type.toUpperCase()} - ${meld.cards.length} cards</span>
                    ${sapawButton}
                  </div>
                  <div class="card-row">${meld.cards.map((card) => renderCard(card, { small: true })).join("")}</div>
                </div>`;
              })
              .join("")
          : `<p class="player-meta">No exposed melds.</p>`;
        return `<section class="meld-lane">
          <h3>${escapeHtml(player.name)} exposed melds</h3>
          <div class="meld-stack">${stacks}</div>
        </section>`;
      })
      .join("");
  }

  function renderSelectedReadout() {
    const cards = selectedCards();
    const label = cards.length ? cards.map(L.cardLabel).join(" ") : "None";
    const type = cards.length >= 3 ? L.getMeldType(cards) : null;
    els["selected-readout"].textContent = type ? `${label} - legal ${type}` : label;
  }

  function setButtonStates() {
    const humanTurn = currentHumanCanAct();
    const phase = game.state.phase;
    const drawCheck = game.canCallDraw(0);
    const tongitsCheck = game.canCallTongits(0);
    els["draw-stock-btn"].disabled = !(humanTurn && phase === "awaitDraw" && game.state.stock.length > 0);
    els["take-discard-btn"].disabled = !(humanTurn && phase === "awaitDraw" && game.getDiscardMeldOptions(0).length > 0);
    els["lay-meld-btn"].disabled = !(humanTurn && ["afterDraw", "dealerDiscard", "mustMeldDiscard"].includes(phase) && selected.size >= 3);
    els["discard-btn"].disabled = !(humanTurn && ["afterDraw", "dealerDiscard"].includes(phase) && selected.size === 1);
    els["tongits-btn"].disabled = !(humanTurn && tongitsCheck.ok);
    els["draw-call-btn"].disabled = !(humanTurn && drawCheck.ok);
    els["sort-hand-btn"].disabled = game.state.roundOver;
    els["auto-group-btn"].disabled = game.state.roundOver;
    els["auto-group-btn"].textContent = `Auto Group: ${handGroupingEnabled ? "On" : "Off"}`;

    const responder = game.getCurrentDrawResponder();
    const humanResponding = game.state.pendingDraw && responder === 0;
    els["draw-response"].hidden = !humanResponding;
    if (humanResponding) {
      const caller = game.state.players[game.state.pendingDraw.callerIndex].name;
      els["draw-response-title"].textContent = `${caller} called Draw`;
      els["draw-response-copy"].textContent = "You have an exposed meld, so you may challenge. Folding avoids the point comparison.";
    }
  }

  function renderLog() {
    els["game-log"].innerHTML = game.log
      .slice(-80)
      .reverse()
      .map((entry) => `<div class="log-entry ${entry.type}">
        <strong>${escapeHtml(entry.time)} - ${escapeHtml(entry.type)}</strong>
        ${escapeHtml(entry.text)}
      </div>`)
      .join("");
  }

  function animateElement(element, className, duration) {
    if (!element) return;
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
    window.setTimeout(() => element.classList.remove(className), duration || 780);
  }

  function flyCard(card, fromElement, toElement, options) {
    if (!fromElement || !toElement) return;
    const settings = Object.assign({ delay: 0, back: false, rotate: 4, scale: 1 }, options || {});
    window.setTimeout(() => {
      const from = fromElement.getBoundingClientRect();
      const to = toElement.getBoundingClientRect();
      if (!from.width || !to.width) return;

      const ghostWrap = document.createElement("div");
      ghostWrap.innerHTML = renderCard(card, { back: settings.back });
      const ghost = ghostWrap.firstElementChild;
      ghost.classList.add("card-ghost");

      const width = Math.min(74, Math.max(48, from.width || 74));
      const height = width * 1.405;
      const startX = from.left + from.width / 2 - width / 2;
      const startY = from.top + from.height / 2 - height / 2;
      const endX = to.left + to.width / 2 - width / 2;
      const endY = to.top + to.height / 2 - height / 2;

      ghost.style.width = `${width}px`;
      ghost.style.height = `${height}px`;
      ghost.style.left = `${startX}px`;
      ghost.style.top = `${startY}px`;
      ghost.style.transform = "translate(0, 0) rotate(0deg) scale(1)";
      document.body.appendChild(ghost);

      window.requestAnimationFrame(() => {
        ghost.classList.add("in-flight");
        ghost.style.transform = `translate(${endX - startX}px, ${endY - startY}px) rotate(${settings.rotate}deg) scale(${settings.scale})`;
      });

      window.setTimeout(() => {
        ghost.remove();
      }, 760);
    }, settings.delay);
  }

  function playerPanel(index) {
    return els[`player-${index}`];
  }

  function cssEscape(value) {
    if (window.CSS && typeof window.CSS.escape === "function") return window.CSS.escape(value);
    return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  function cardElement(cardId) {
    if (!cardId) return null;
    return document.querySelector(`.card[data-card-id="${cssEscape(cardId)}"]`);
  }

  function meldElement(meldId) {
    if (!meldId) return null;
    return document.querySelector(`.meld-group[data-meld-id="${cssEscape(meldId)}"]`);
  }

  function emphasizeDrawnCard(data) {
    window.setTimeout(() => {
      if (data.playerIndex === 0 && data.card) {
        const card = cardElement(data.card.id);
        if (card) {
          animateElement(card, "anim-new-card-glow", 4200);
          return;
        }
      }
      animateElement(playerPanel(data.playerIndex), "anim-hidden-card-glow", 1200);
    }, 620);
  }

  function animateEvent(entry) {
    const data = entry.data || {};
    if (entry.type === "shuffle") {
      animateElement(els["card-table"], "anim-shuffle", 1100);
      animateElement(els["stock-pile"], "anim-stock-ready", 900);
    } else if (entry.type === "deal") {
      game.state.players.forEach((player) => animateElement(playerPanel(player.index), "anim-deal-receive", 900));
      game.state.players.forEach((player, playerOffset) => {
        for (let i = 0; i < 3; i += 1) {
          flyCard(null, els["stock-pile"], playerPanel(player.index), {
            back: true,
            delay: playerOffset * 70 + i * 130,
            rotate: player.index === 1 ? -6 : player.index === 2 ? 6 : 2,
            scale: player.index === 0 ? 1 : .72
          });
        }
      });
    } else if (entry.type === "turn") {
      animateElement(playerPanel(data.playerIndex), "anim-turn-arrive", 760);
      animateElement(els["turn-banner"], "anim-turn-banner", 760);
    } else if (entry.type === "draw") {
      if (data.source === "stock") animateElement(els["stock-pile"], "anim-stock-draw", 720);
      if (data.source === "discard") animateElement(els["discard-pile"], "anim-discard-take", 720);
      animateElement(playerPanel(data.playerIndex), "anim-card-receive", 760);
      flyCard(data.card, data.source === "stock" ? els["stock-pile"] : els["discard-pile"], playerPanel(data.playerIndex), {
        back: data.source === "stock" && data.playerIndex !== 0,
        rotate: data.playerIndex === 1 ? -6 : data.playerIndex === 2 ? 6 : 2,
        scale: data.playerIndex === 0 ? 1 : .72
      });
      emphasizeDrawnCard(data);
    } else if (entry.type === "discard") {
      animateElement(playerPanel(data.playerIndex), "anim-card-send", 680);
      animateElement(els["discard-pile"], "anim-discard-land", 820);
      flyCard(data.card, playerPanel(data.playerIndex), els["discard-pile"], {
        rotate: data.playerIndex === 1 ? 7 : -7,
        scale: 1
      });
    } else if (entry.type === "meld") {
      animateElement(playerPanel(data.playerIndex), "anim-card-send", 680);
      animateElement(meldElement(data.meldId), "anim-meld-open", 900);
      (data.cards || []).forEach((card, index) => {
        flyCard(card, playerPanel(data.playerIndex), meldElement(data.meldId), {
          delay: index * 90,
          rotate: -4 + index * 2,
          scale: .72
        });
      });
    } else if (entry.type === "sapaw") {
      animateElement(playerPanel(data.playerIndex), "anim-card-send", 680);
      animateElement(meldElement(data.meldId), "anim-sapaw-land", 900);
      animateElement(playerPanel(data.ownerIndex), "anim-draw-blocked", 900);
      flyCard(data.card, playerPanel(data.playerIndex), meldElement(data.meldId), {
        rotate: 6,
        scale: .72
      });
    } else if (entry.type === "draw-call") {
      animateElement(playerPanel(data.callerIndex), "anim-draw-call", 900);
      animateElement(els["card-table"], "anim-table-tension", 900);
    } else if (entry.type === "challenge") {
      animateElement(playerPanel(data.playerIndex), "anim-challenge", 820);
    } else if (entry.type === "fold") {
      animateElement(playerPanel(data.playerIndex), "anim-fold", 740);
    } else if (entry.type === "burn") {
      animateElement(playerPanel(data.playerIndex), "anim-burn", 1100);
    } else if (entry.type === "win") {
      animateElement(playerPanel(data.winnerIndex), "anim-win", 1200);
      animateElement(els["card-table"], "anim-win-table", 1200);
    } else if (entry.type === "invalid") {
      animateElement(els.feedback, "anim-feedback", 620);
    }
  }

  function handleNewEvents() {
    const events = game.log.filter((entry) => entry.id > lastHandledEventId);
    events.forEach((entry, index) => {
      window.setTimeout(() => {
        audio.play(entry.type);
        animateEvent(entry);
      }, index * 120);
    });
    if (events.length) lastHandledEventId = events[events.length - 1].id;
  }

  function renderSummary() {
    const summary = game.state.roundSummary;
    if (!summary || !game.state.roundOver) {
      els["summary-panel"].hidden = true;
      return;
    }

    const calloutByReason = {
      tongits: "TONGITS!",
      draw: summary.challengers.length ? "DRAW CHALLENGE!" : "DRAW!",
      stock: summary.winnerIndex === null || summary.winnerIndex === undefined ? "DECK EMPTY!" : "LOW POINTS!"
    };
    const callout = calloutByReason[summary.reason] || `${summary.reasonLabel.toUpperCase()}!`;
    const winLine =
      summary.winnerIndex === null || summary.winnerIndex === undefined
        ? "No eligible winner"
        : `${summary.winnerName} wins`;
    const howLine =
      summary.reason === "tongits"
        ? `${summary.winnerName} emptied the hand or grouped every remaining card into legal melds.`
        : summary.reason === "draw"
          ? `${summary.winnerName} won the Draw resolution${summary.challengers.length ? " after a challenge" : " after folds"}.`
          : summary.winnerIndex === null || summary.winnerIndex === undefined
            ? "The stock ran out and every player was sunog, so no low-point winner was awarded."
            : `${summary.winnerName} won the low-point comparison after the stock ran out.`;

    els["summary-title"].textContent = `Round ${summary.roundNumber}`;
    const playersHtml = game.state.players
      .map((player) => {
        const dead = summary.deadwood[player.index];
        const payment = summary.payments[player.index];
        const deadCards = dead.deadwoodCards.length ? dead.deadwoodCards.map(L.cardLabel).join(" ") : "none";
        const hiddenMelds = dead.coveredMelds.length
          ? dead.coveredMelds.map((meld) => `${meld.type}: ${meld.cards.map(L.cardLabel).join(" ")}`).join("; ")
          : "none";
        const classes = [
          "summary-player",
          summary.winnerIndex === player.index ? "winner" : "",
          summary.burned[player.index] ? "burned" : ""
        ]
          .filter(Boolean)
          .join(" ");
        return `<section class="${classes}">
          <h3>${escapeHtml(player.name)} ${summary.winnerIndex === player.index ? "wins" : ""}</h3>
          <p><strong>Opened:</strong> ${summary.opened[player.index] ? "yes" : "no"} - <strong>Sunog:</strong> ${summary.burned[player.index] ? "yes" : "no"}</p>
          <p><strong>Deadwood:</strong> ${dead.points} (${escapeHtml(deadCards)})</p>
          <p><strong>Hidden meld credit:</strong> ${escapeHtml(hiddenMelds)}</p>
          <p><strong>Score change:</strong> ${payment > 0 ? "+" : ""}${payment}</p>
        </section>`;
      })
      .join("");

    const details = summary.details.length
      ? `<ul>${summary.details.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`
      : "<p>No score exchanged.</p>";

    els["summary-content"].innerHTML = `
      <section class="summary-callout ${summary.reason}">
        <div class="summary-callout-label">${escapeHtml(callout)}</div>
        <div class="summary-winner-line">${escapeHtml(winLine)}</div>
        <p>${escapeHtml(howLine)}</p>
      </section>
      <p><strong>Details:</strong> ${escapeHtml(summary.detail)}</p>
      <div class="summary-grid">${playersHtml}</div>
      <h3>Payments</h3>
      ${details}
    `;
    els["summary-panel"].hidden = false;
  }

  function render(scheduleBots) {
    renderScoreStrip();
    renderPiles();
    renderTurnBanner();
    renderMeldBoard();
    renderPlayer(1);
    renderPlayer(2);
    renderPlayer(0);
    renderSelectedReadout();
    setButtonStates();
    renderLog();
    renderSummary();
    wireDynamicEvents();
    handleNewEvents();
    if (scheduleBots !== false) setTimeout(runBots, 80);
  }

  function humanAction(fn, clearSelection) {
    audio.unlock();
    const result = fn();
    handleResult(result, clearSelection);
  }

  function takeDiscardForHuman() {
    const result = game.drawFromDiscard(0);
    if (!result.ok) return result;

    const groups = getRequiredDiscardMeldGroups(game.state.players[0]);
    if (groups.length === 1) {
      selected.clear();
      return game.exposeMeld(0, groups[0].cards.map((card) => card.id));
    }

    selected.clear();
    setFeedback("Choose which required house to expose. A discard pickup cannot stay hidden in hand.");
    return result;
  }

  function wireDynamicEvents() {
    document.querySelectorAll("#player-0 .card[data-card-id]").forEach((node) => {
      node.addEventListener("click", () => {
        audio.unlock();
        const id = node.dataset.cardId;
        if (selected.has(id)) selected.delete(id);
        else selected.add(id);
        setFeedback("");
        render(false);
      });
      node.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          node.click();
        }
      });
      node.addEventListener("dragstart", (event) => {
        audio.unlock();
        const id = node.dataset.cardId;
        if (!selected.has(id)) {
          selected.clear();
          selected.add(id);
        }
        node.classList.add("dragging");
        event.dataTransfer.setData("text/plain", JSON.stringify(Array.from(selected)));
      });
      node.addEventListener("dragend", () => {
        node.classList.remove("dragging");
      });
    });

    document.querySelectorAll(".sapaw-btn").forEach((button) => {
      button.addEventListener("click", () => {
        const card = selectedCards()[0];
        if (!card) {
          setFeedback("Select one card to sapaw.");
          return;
        }
        humanAction(() => game.layOff(0, card.id, Number(button.dataset.owner), button.dataset.meldId), true);
      });
    });

    document.querySelectorAll(".hidden-group-select").forEach((button) => {
      button.addEventListener("click", () => {
        const group = getHiddenHandGroups(game.state.players[0])[Number(button.dataset.groupIndex)];
        if (!group || group.type === "deadwood") return;
        selected.clear();
        group.cards.forEach((card) => selected.add(card.id));
        setFeedback(`${group.type} selected. Use Lay Meld to expose it, or keep it hidden in hand.`);
        render(false);
      });
    });

    document.querySelectorAll(".required-meld-btn").forEach((button) => {
      button.addEventListener("click", () => {
        const group = getRequiredDiscardMeldGroups(game.state.players[0])[Number(button.dataset.groupIndex)];
        if (!group) {
          setFeedback("That required discard meld is no longer available.");
          return;
        }
        selected.clear();
        group.cards.forEach((card) => selected.add(card.id));
        humanAction(() => game.exposeMeld(0, group.cards.map((card) => card.id)), true);
      });
    });

    document.querySelectorAll(".meld-group").forEach((group) => {
      group.addEventListener("dragover", (event) => {
        event.preventDefault();
        group.classList.add("drop-ready");
      });
      group.addEventListener("dragleave", () => group.classList.remove("drop-ready"));
      group.addEventListener("drop", (event) => {
        event.preventDefault();
        group.classList.remove("drop-ready");
        const dragged = readDraggedIds(event);
        if (dragged.length !== 1) {
          setFeedback("Drop exactly one card onto an exposed meld for sapaw.");
          return;
        }
        humanAction(() => game.layOff(0, dragged[0], Number(group.dataset.owner), group.dataset.meldId), true);
      });
    });
  }

  function readDraggedIds(event) {
    try {
      return JSON.parse(event.dataTransfer.getData("text/plain")) || [];
    } catch (error) {
      return [];
    }
  }

  function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function runBots() {
    if (botBusy || !game || game.state.roundOver) return;
    botBusy = true;
    try {
      while (!game.state.roundOver) {
        if (game.state.pendingDraw) {
          const responder = game.getCurrentDrawResponder();
          if (responder === null) {
            render(false);
            continue;
          }
          if (responder === 0) break;
          aiThinkingIndex = responder;
          render(false);
          await delay(BOT_DRAW_RESPONSE_DELAY_MS);
          aiThinkingIndex = null;
          const response = AI.answerDraw(game, responder);
          game.respondToDraw(responder, response);
          selected.clear();
          render(false);
          await delay(BOT_AFTER_ACTION_PAUSE_MS);
          continue;
        }

        const current = game.state.currentPlayerIndex;
        if (current === 0) break;
        aiThinkingIndex = current;
        render(false);
        await delay(BOT_THINK_DELAY_MS);
        aiThinkingIndex = null;
        AI.playTurn(game, current);
        selected.clear();
        render(false);
        await delay(BOT_AFTER_ACTION_PAUSE_MS);
      }
    } finally {
      aiThinkingIndex = null;
      botBusy = false;
      render(false);
    }
  }

  function bindStaticEvents() {
    els["new-game-btn"].addEventListener("click", () => {
      audio.unlock();
      selected.clear();
      lastHandledEventId = 0;
      els["summary-panel"].hidden = true;
      game.newGame({
        seed: Date.now(),
        difficulties: [els["bot1-difficulty"].value, els["bot2-difficulty"].value]
      });
      render();
    });

    els["restart-round-btn"].addEventListener("click", () => {
      audio.unlock();
      selected.clear();
      els["summary-panel"].hidden = true;
      game.options.difficulties = [els["bot1-difficulty"].value, els["bot2-difficulty"].value];
      game.newRound();
      render();
    });

    els["next-round-btn"].addEventListener("click", () => {
      audio.unlock();
      selected.clear();
      els["summary-panel"].hidden = true;
      game.options.difficulties = [els["bot1-difficulty"].value, els["bot2-difficulty"].value];
      game.newRound();
      render();
    });

    els["rules-btn"].addEventListener("click", () => {
      audio.unlock();
      els["rules-panel"].hidden = false;
    });

    els["close-rules-btn"].addEventListener("click", () => {
      els["rules-panel"].hidden = true;
    });

    els["rules-panel"].addEventListener("click", (event) => {
      if (event.target === els["rules-panel"]) els["rules-panel"].hidden = true;
    });

    els["draw-stock-btn"].addEventListener("click", () => {
      humanAction(() => game.drawFromStock(0), true);
    });

    els["take-discard-btn"].addEventListener("click", () => {
      humanAction(() => takeDiscardForHuman(), false);
    });

    els["lay-meld-btn"].addEventListener("click", () => {
      humanAction(() => game.exposeMeld(0, Array.from(selected)), true);
    });

    els["discard-btn"].addEventListener("click", () => {
      const cards = Array.from(selected);
      if (cards.length !== 1) {
        setFeedback("Select exactly one card to discard.");
        return;
      }
      humanAction(() => game.discard(0, cards[0]), true);
    });

    els["tongits-btn"].addEventListener("click", () => {
      humanAction(() => game.callTongits(0), true);
    });

    els["draw-call-btn"].addEventListener("click", () => {
      humanAction(() => game.callDraw(0), true);
    });

    els["sort-hand-btn"].addEventListener("click", () => {
      audio.unlock();
      const player = game.state.players[0];
      player.hand = L.sortCards(player.hand);
      handGroupingEnabled = false;
      render(false);
    });

    els["auto-group-btn"].addEventListener("click", () => {
      audio.unlock();
      handGroupingEnabled = !handGroupingEnabled;
      render(false);
    });

    els["challenge-btn"].addEventListener("click", () => {
      humanAction(() => game.respondToDraw(0, "challenge"), true);
    });

    els["fold-btn"].addEventListener("click", () => {
      humanAction(() => game.respondToDraw(0, "fold"), true);
    });

    els["stock-pile"].addEventListener("click", () => {
      if (!els["draw-stock-btn"].disabled) humanAction(() => game.drawFromStock(0), true);
    });

    els["discard-pile"].addEventListener("click", () => {
      if (!els["take-discard-btn"].disabled) humanAction(() => takeDiscardForHuman(), false);
    });

    els["discard-pile"].addEventListener("dragover", (event) => {
      event.preventDefault();
      els["discard-pile"].classList.add("drop-ready");
    });

    els["discard-pile"].addEventListener("dragleave", () => {
      els["discard-pile"].classList.remove("drop-ready");
    });

    els["discard-pile"].addEventListener("drop", (event) => {
      event.preventDefault();
      els["discard-pile"].classList.remove("drop-ready");
      const dragged = readDraggedIds(event);
      if (dragged.length !== 1) {
        setFeedback("Drop exactly one card onto the discard pile.");
        return;
      }
      selected.clear();
      selected.add(dragged[0]);
      humanAction(() => game.discard(0, dragged[0]), true);
    });

    [els["bot1-difficulty"], els["bot2-difficulty"]].forEach((select) => {
      select.addEventListener("change", () => {
        game.options.difficulties = [els["bot1-difficulty"].value, els["bot2-difficulty"].value];
        game.state.players[1].difficulty = els["bot1-difficulty"].value;
        game.state.players[2].difficulty = els["bot2-difficulty"].value;
        render(false);
      });
    });

    els["card-theme-select"].addEventListener("change", () => {
      applyCardTheme();
      render(false);
    });
  }

  function init() {
    cacheEls();
    applyCardTheme();
    game = new L.TongitsGame({
      seed: Date.now(),
      botNames: ["Maya", "Lito"],
      difficulties: [els["bot1-difficulty"].value, els["bot2-difficulty"].value]
    });
    bindStaticEvents();
    render();
  }

  init();
})();
