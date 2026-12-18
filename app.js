/**
 * 行者解忧馆 · 核心交互与音画合成引擎
 * 模块：宋式三色循环切换 / 忘忧小炉(Canvas火星+WebAudio柴火) / 宋式解忧签(长按抽签+三层景深竖版壁纸) / 4-7-8呼吸光球(WebAudio颂钵泛音)
 * 域名：['jieyou', 'xingzheji', 'com'].join('.')
 */

(function () {
  "use strict";

  // ==================== 1. 全局状态与工具函数 ====================
  const THEMES = [
    { key: "celadon", label: "瓷青", metaColor: "#F2F5F4" },
    { key: "silk", label: "绢本", metaColor: "#ECE9E2" },
    { key: "ink", label: "黛瓦", metaColor: "#141819" }
  ];

  const state = {
    soundEnabled: true,
    theme: "celadon",
    currentTab: "panel-furnace",
    isBurning: false,
    currentLot: null,
    lastLotIndex: -1,
    breath: {
      isRunning: false,
      totalRounds: 3,
      currentRound: 1,
      phase: "idle", // idle | inhale | hold | exhale
      remainingSec: 0,
      timerId: null
    }
  };

  // 安全震动封装（兼容 iOS Safari 无 vibrate 报错）
  function triggerVibrate(pattern) {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(pattern);
      } catch (e) {
        // 忽略不支持设备的异常
      }
    }
  }

  // ==================== 2. Web Audio API 实时声学合成引擎 ====================
  const SoundEngine = {
    ctx: null,

    init() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    },

    // 2.1 实时合成柴火燃烧白噪音 + 噼啪火星声（持续约 3.2 秒）
    playFireBurn(durationSec = 3.2) {
      if (!state.soundEnabled) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const sampleRate = this.ctx.sampleRate;
      const frameCount = Math.floor(sampleRate * durationSec);
      const noiseBuffer = this.ctx.createBuffer(1, frameCount, sampleRate);
      const data = noiseBuffer.getChannelData(0);

      let lastOut = 0.0;
      for (let i = 0; i < frameCount; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.04 * white) / 1.04;
        let sample = lastOut * 2.6;
        if (Math.random() < 0.0018) {
          sample += (Math.random() * 2 - 1) * 0.65;
        }
        data[i] = Math.max(-1, Math.min(1, sample));
      }

      const noiseSource = this.ctx.createBufferSource();
      noiseSource.buffer = noiseBuffer;

      const bandpass = this.ctx.createBiquadFilter();
      bandpass.type = "bandpass";
      bandpass.frequency.setValueAtTime(420, now);
      bandpass.frequency.exponentialRampToValueAtTime(680, now + durationSec * 0.5);
      bandpass.frequency.exponentialRampToValueAtTime(280, now + durationSec);
      bandpass.Q.value = 0.85;
      const gainNode = this.ctx.createGain();
      gainNode.gain.setValueAtTime(0.001, now);
      gainNode.gain.linearRampToValueAtTime(0.24, now + 0.45);
      gainNode.gain.setValueAtTime(0.22, now + durationSec - 0.9);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

      noiseSource.connect(bandpass);
      bandpass.connect(gainNode);
      gainNode.connect(this.ctx.destination);

      noiseSource.start(now);
      noiseSource.stop(now + durationSec);
    },

    // 2.2 实时合成空灵颂钵（Singing Bowl）正弦波泛音
    playSingingBowl(baseFreq = 432, durationSec = 3.8) {
      if (!state.soundEnabled) return;
      this.init();
      if (!this.ctx) return;

      const now = this.ctx.currentTime;
      const partials = [
        { ratio: 1.0, gain: 0.22, decay: durationSec },
        { ratio: 1.003, gain: 0.14, decay: durationSec * 0.95 },
        { ratio: 2.756, gain: 0.08, decay: durationSec * 0.65 },
        { ratio: 5.404, gain: 0.03, decay: durationSec * 0.4 }
      ];

      partials.forEach((p) => {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();

        osc.type = "sine";
        osc.frequency.setValueAtTime(baseFreq * p.ratio, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(p.gain, now + 0.06);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

        osc.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now);
        osc.stop(now + p.decay + 0.05);
      });
    },

    // 2.3 抽签竹签轻响
    playLotChime() {
      this.playSingingBowl(528, 2.4);
    }
  };

  // ==================== 3. 全局宋式三色主题、声音与导航切换 ====================
  function initGlobalControls() {
    const htmlEl = document.documentElement;
    const metaTheme = document.getElementById("metaThemeColor");
    const themeBtn = document.getElementById("themeToggleBtn");
    const themeIcon = document.getElementById("themeIcon");
    const soundBtn = document.getElementById("soundToggleBtn");
    const soundIcon = document.getElementById("soundIcon");

    const savedTheme = localStorage.getItem("xingzheji_theme");
    if (THEMES.some((t) => t.key === savedTheme)) {
      state.theme = savedTheme;
    } else if (savedTheme === "dark") {
      state.theme = "ink";
    } else {
      state.theme = "celadon";
    }
    applyTheme(state.theme);

    function applyTheme(themeKey) {
      const cfg = THEMES.find((t) => t.key === themeKey) || THEMES[0];
      state.theme = cfg.key;
      htmlEl.setAttribute("data-theme", cfg.key);
      if (themeIcon) themeIcon.textContent = cfg.label;
      if (metaTheme) metaTheme.setAttribute("content", cfg.metaColor);
      localStorage.setItem("xingzheji_theme", cfg.key);
    }

    themeBtn.addEventListener("click", () => {
      SoundEngine.init();
      const idx = THEMES.findIndex((t) => t.key === state.theme);
      const nextCfg = THEMES[(idx + 1) % THEMES.length];
      applyTheme(nextCfg.key);
      triggerVibrate(15);
    });

    soundBtn.addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      soundIcon.textContent = state.soundEnabled ? "雅音开" : "雅音关";
      soundBtn.classList.toggle("muted", !state.soundEnabled);
      if (state.soundEnabled) {
        SoundEngine.init();
        SoundEngine.playSingingBowl(528, 1.2);
      }
      triggerVibrate(15);
    });
    const navTabs = document.querySelectorAll(".nav-tab");
    const tabPanels = document.querySelectorAll(".tab-panel");

    navTabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const targetId = tab.getAttribute("data-target");
        if (!targetId || targetId === state.currentTab) return;

        SoundEngine.init();
        triggerVibrate(12);

        if (state.currentTab === "panel-breath" && state.breath.isRunning) {
          stopBreathing(true);
        }

        state.currentTab = targetId;

        navTabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle("active", active);
          t.setAttribute("aria-selected", active ? "true" : "false");
        });

        tabPanels.forEach((panel) => {
          const isMatch = panel.id === targetId;
          panel.classList.toggle("active", isMatch);
          if (isMatch) {
            panel.removeAttribute("hidden");
          } else {
            panel.setAttribute("hidden", "true");
          }
        });
      });
    });
  }

  // ==================== 4. TAB 1：忘忧小炉（火星粒子 + 柴火音效） ====================
  function initFurnaceModule() {
    const worryInput = document.getElementById("worryInput");
    const charCount = document.getElementById("charCount");
    const clearTextBtn = document.getElementById("clearTextBtn");
    const burnBtn = document.getElementById("burnBtn");
    const burnBtnText = document.getElementById("burnBtnText");
    const letterPaper = document.getElementById("letterPaper");
    const ashComfortCard = document.getElementById("ashComfortCard");
    const comfortQuoteText = document.getElementById("comfortQuoteText");
    const writeAgainBtn = document.getElementById("writeAgainBtn");
    const letterDate = document.getElementById("letterDate");
    const canvas = document.getElementById("fireCanvas");
    const ctx = canvas.getContext("2d");

    const now = new Date();
    const monthNames = ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"];
    const hour = now.getHours();
    const period = hour < 6 ? "夜阑" : hour < 11 ? "清晓" : hour < 14 ? "午晴" : hour < 18 ? "暮色" : "灯下";
    if (letterDate) {
      letterDate.textContent = `${monthNames[now.getMonth()]} · ${period}手书`;
    }

    worryInput.addEventListener("input", () => {
      charCount.textContent = String(worryInput.value.length);
    });

    clearTextBtn.addEventListener("click", () => {
      if (state.isBurning) return;
      worryInput.value = "";
      charCount.textContent = "0";
      worryInput.focus();
    });

    let particles = [];
    let animFrameId = null;

    function resizeFireCanvas() {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function spawnEmbers(width, height, count) {
      for (let i = 0; i < count; i++) {
        const isAsh = Math.random() < 0.25;
        particles.push({
          x: width * (0.12 + Math.random() * 0.76),
          y: height * (0.55 + Math.random() * 0.38),
          vx: (Math.random() - 0.5) * 1.4,
          vy: -(1.4 + Math.random() * 2.8),
          size: isAsh ? 2 + Math.random() * 2.5 : 1.5 + Math.random() * 3.2,
          alpha: 0.85 + Math.random() * 0.15,
          decay: 0.008 + Math.random() * 0.012,
          wobble: Math.random() * Math.PI * 2,
          isAsh
        });
      }
    }

    function renderParticles(width, height, spawning) {
      ctx.clearRect(0, 0, width, height);

      if (spawning) {
        spawnEmbers(width, height, 6);
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.wobble += 0.08;
        p.x += p.vx + Math.sin(p.wobble) * 0.65;
        p.y += p.vy;
        p.alpha -= p.decay;

        if (p.alpha <= 0) {
          particles.splice(i, 1);
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        if (p.isAsh) {
          ctx.fillStyle = state.theme === "ink" ? "#8C9597" : "#4E5E61";
          ctx.fillRect(p.x, p.y, p.size * 1.4, p.size * 0.7);
        } else {
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.2);
          grad.addColorStop(0, "#FFF3C4");
          grad.addColorStop(0.45, "#F27D38");
          grad.addColorStop(1, "rgba(168, 59, 50, 0)");
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    burnBtn.addEventListener("click", () => {
      if (state.isBurning) return;

      const content = worryInput.value.trim();
      if (!content) {
        worryInput.focus();
        worryInput.setAttribute("placeholder", "先写下哪怕几个字的心事吧，炉火正暖……");
        triggerVibrate(20);
        return;
      }

      state.isBurning = true;
      burnBtn.disabled = true;
      burnBtnText.textContent = "炉火焚念中…";
      triggerVibrate([30, 40, 60]);

      SoundEngine.playFireBurn(3.3);
      resizeFireCanvas();
      const rect = canvas.getBoundingClientRect();
      particles = [];
      spawnEmbers(rect.width, rect.height, 48);

      letterPaper.classList.add("burning");

      const startTime = performance.now();
      const burnDuration = 2600;

      function loop(nowTime) {
        const elapsed = nowTime - startTime;
        const stillSpawning = elapsed < 1900;
        renderParticles(rect.width, rect.height, stillSpawning);

        if (elapsed < burnDuration || particles.length > 0) {
          animFrameId = requestAnimationFrame(loop);
        } else {
          ctx.clearRect(0, 0, rect.width, rect.height);
        }
      }
      animFrameId = requestAnimationFrame(loop);

      setTimeout(() => {
        worryInput.value = "";
        charCount.textContent = "0";

        const quotes = (window.XINGZHE_DATA && window.XINGZHE_DATA.comfortQuotes) || [
          "烟消云散，旧念已随风去。你此刻很安全，也很自由。"
        ];
        const randomQuote = quotes[Math.floor(Math.random() * quotes.length)];
        comfortQuoteText.textContent = randomQuote;

        letterPaper.classList.add("hidden");
        ashComfortCard.classList.remove("hidden");
        burnBtn.classList.add("hidden");
        state.isBurning = false;
      }, 2100);
    });

    writeAgainBtn.addEventListener("click", () => {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
      }
      particles = [];
      ashComfortCard.classList.add("hidden");
      letterPaper.classList.remove("hidden", "burning");
      burnBtn.classList.remove("hidden");
      burnBtn.disabled = false;
      burnBtnText.textContent = "投入忘忧小炉";
      worryInput.focus();
    });
  }

  // ==================== 5. TAB 2：宋式解忧签 + 三层景深水墨壁纸 ====================
  function initLotsModule() {
    const vesselWrapper = document.getElementById("lotVesselWrapper");
    const drawLotBtn = document.getElementById("drawLotBtn");
    const holdCircle = document.getElementById("holdProgressCircle");
    const vesselHint = document.getElementById("vesselHintText");
    const lotCard = document.getElementById("lotCard");
    const lotNumber = document.getElementById("lotNumber");
    const lotTag = document.getElementById("lotTag");
    const lotVerse = document.getElementById("lotVerse");
    const lotInsight = document.getElementById("lotInsight");
    const redrawLotBtn = document.getElementById("redrawLotBtn");
    const savePosterBtn = document.getElementById("savePosterBtn");

    const posterModal = document.getElementById("posterModal");
    const posterBackdrop = document.getElementById("posterBackdrop");
    const closePosterBtn = document.getElementById("closePosterBtn");
    const posterPreviewImg = document.getElementById("posterPreviewImg");
    const downloadPosterLink = document.getElementById("downloadPosterLink");

    const CIRCUMFERENCE = 515.22;
    const HOLD_DURATION = 2000;
    let holdStart = 0;
    let holdRaf = null;
    let isPressing = false;
    let lastVibrateStep = 0;

    function resetHoldUI() {
      isPressing = false;
      drawLotBtn.classList.remove("pressing");
      holdCircle.style.strokeDashoffset = String(CIRCUMFERENCE);
      vesselHint.textContent = "长按两秒 · 静心抽签";
      if (holdRaf) {
        cancelAnimationFrame(holdRaf);
        holdRaf = null;
      }
    }
    function startHold(e) {
      if (e.type === "mousedown" && e.button !== 0) return;
      SoundEngine.init();
      isPressing = true;
      holdStart = performance.now();
      lastVibrateStep = 0;
      drawLotBtn.classList.add("pressing");
      vesselHint.textContent = "静心凝神…";
      triggerVibrate(18);

      function step(nowTime) {
        if (!isPressing) return;
        const elapsed = nowTime - holdStart;
        const progress = Math.min(elapsed / HOLD_DURATION, 1);
        const offset = CIRCUMFERENCE * (1 - progress);
        holdCircle.style.strokeDashoffset = String(offset);

        const currentStep = Math.floor(elapsed / 500);
        if (currentStep > lastVibrateStep && progress < 1) {
          lastVibrateStep = currentStep;
          triggerVibrate(12);
        }

        if (progress >= 1) {
          isPressing = false;
          drawLotBtn.classList.remove("pressing");
          completeDrawLot();
        } else {
          holdRaf = requestAnimationFrame(step);
        }
      }

      holdRaf = requestAnimationFrame(step);
    }

    function cancelHold() {
      if (!isPressing) return;
      resetHoldUI();
    }

    function completeDrawLot() {
      triggerVibrate([35, 50, 40]);
      SoundEngine.playLotChime();

      const lots = (window.XINGZHE_DATA && window.XINGZHE_DATA.lots) || [];
      if (lots.length === 0) return;

      let idx = Math.floor(Math.random() * lots.length);
      if (lots.length > 1 && idx === state.lastLotIndex) {
        idx = (idx + 1) % lots.length;
      }
      state.lastLotIndex = idx;
      const chosen = lots[idx];
      state.currentLot = chosen;

      lotNumber.textContent = chosen.numText;
      lotTag.textContent = chosen.tag;
      lotVerse.textContent = chosen.verse;
      lotInsight.textContent = chosen.insight;

      vesselWrapper.classList.add("hidden");
      lotCard.classList.remove("hidden");
      resetHoldUI();
    }

    drawLotBtn.addEventListener("touchstart", startHold, { passive: true });
    drawLotBtn.addEventListener("touchend", cancelHold);
    drawLotBtn.addEventListener("touchcancel", cancelHold);
    drawLotBtn.addEventListener("mousedown", startHold);
    window.addEventListener("mouseup", cancelHold);
    drawLotBtn.addEventListener("contextmenu", (e) => e.preventDefault());

    redrawLotBtn.addEventListener("click", () => {
      SoundEngine.init();
      triggerVibrate(15);
      lotCard.classList.add("hidden");
      vesselWrapper.classList.remove("hidden");
      resetHoldUI();
    });

    // ==================== 生成宋画三层景深竖版壁纸（近檐 · 远山 · 虹桥） ====================
    let currentPosterBlobUrl = null;

    function generateSongPoster(lot, callback) {
      const W = 1080;
      const H = 1920;
      const offCanvas = document.createElement("canvas");
      offCanvas.width = W;
      offCanvas.height = H;
      const c = offCanvas.getContext("2d");

      const theme = state.theme;
      const isDark = theme === "ink";
      const isSilk = theme === "silk";

      // 1. 三套宋式底色渐变（瓷青映雪 / 绢本水墨 / 黛瓦夜览）
      const bgGrad = c.createLinearGradient(0, 0, W, H);
      if (isDark) {
        bgGrad.addColorStop(0, "#1A1F21");
        bgGrad.addColorStop(0.5, "#141819");
        bgGrad.addColorStop(1, "#0F1213");
      } else if (isSilk) {
        bgGrad.addColorStop(0, "#F3F0E9");
        bgGrad.addColorStop(0.5, "#ECE9E2");
        bgGrad.addColorStop(1, "#E2DDD3");
      } else {
        bgGrad.addColorStop(0, "#F7FAF9");
        bgGrad.addColorStop(0.5, "#F2F5F4");
        bgGrad.addColorStop(1, "#E5ECEA");
      }
      c.fillStyle = bgGrad;
      c.fillRect(0, 0, W, H);

      // 2. 细腻宣纸纤维颗粒
      c.fillStyle = isDark ? "rgba(255,255,255,0.015)" : "rgba(56,100,108,0.022)";
      for (let i = 0; i < 1800; i++) {
        c.fillRect(Math.random() * W, Math.random() * H, 2, 2);
      }

      // 3. 【远景】烟岚远山（Y: 640 ~ 1240）
      c.save();
      const farHillGrad1 = c.createLinearGradient(0, 620, 0, 1040);
      farHillGrad1.addColorStop(0, isDark ? "rgba(111,163,172,0.06)" : "rgba(56,100,108,0.055)");
      farHillGrad1.addColorStop(1, "rgba(56,100,108,0)");
      c.fillStyle = farHillGrad1;
      c.beginPath();
      c.moveTo(82, 840);
      c.quadraticCurveTo(280, 670, 510, 790);
      c.quadraticCurveTo(760, 910, W - 82, 730);
      c.lineTo(W - 82, 1040);
      c.lineTo(82, 1040);
      c.closePath();
      c.fill();
      const farHillGrad2 = c.createLinearGradient(0, 800, 0, 1250);
      farHillGrad2.addColorStop(0, isDark ? "rgba(111,163,172,0.075)" : "rgba(56,100,108,0.068)");
      farHillGrad2.addColorStop(1, "rgba(56,100,108,0)");
      c.fillStyle = farHillGrad2;
      c.beginPath();
      c.moveTo(82, 960);
      c.quadraticCurveTo(360, 1060, 640, 880);
      c.quadraticCurveTo(840, 760, W - 82, 910);
      c.lineTo(W - 82, 1250);
      c.lineTo(82, 1250);
      c.closePath();
      c.fill();
      c.restore();

      // 4. 【中景】底部《清明上河图》汴河虹桥与垂柳
      c.save();
      const shoreGrad = c.createLinearGradient(0, 1540, 0, H - 64);
      shoreGrad.addColorStop(0, "rgba(56,100,108,0)");
      shoreGrad.addColorStop(1, isDark ? "rgba(111,163,172,0.11)" : "rgba(56,100,108,0.1)");
      c.fillStyle = shoreGrad;
      c.fillRect(82, 1540, W - 164, H - 1604);

      c.strokeStyle = isDark ? "rgba(111,163,172,0.26)" : "rgba(56,100,108,0.24)";
      c.lineCap = "round";
      c.lineWidth = 5.5;
      c.beginPath();
      c.moveTo(200, 1745);
      c.quadraticCurveTo(540, 1535, 880, 1745);
      c.stroke();

      c.lineWidth = 2.8;
      c.beginPath();
      c.moveTo(235, 1758);
      c.quadraticCurveTo(540, 1565, 845, 1758);
      c.stroke();

      c.setLineDash([8, 12]);
      c.beginPath();
      c.moveTo(218, 1722);
      c.quadraticCurveTo(540, 1516, 862, 1722);
      c.stroke();
      c.setLineDash([]);

      c.lineWidth = 2.2;
      c.beginPath();
      c.moveTo(115, 1775);
      c.quadraticCurveTo(325, 1760, 540, 1775);
      c.quadraticCurveTo(755, 1790, 965, 1775);
      c.stroke();

      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(868, 1480);
      c.quadraticCurveTo(830, 1570, 852, 1665);
      c.moveTo(895, 1498);
      c.quadraticCurveTo(862, 1582, 884, 1678);
      c.moveTo(918, 1525);
      c.quadraticCurveTo(892, 1595, 908, 1668);
      c.stroke();
      c.restore();

      // 5. 【近景】宋式双线外框 + 顶部《营造法式》屋脊斗拱
      const borderColor = isDark ? "rgba(111,163,172,0.28)" : "rgba(56,100,108,0.34)";
      const accentMain = isDark ? "#6FA3AC" : isSilk ? "#2B2A28" : "#38646C";
      const cinnabar = isDark ? "#C4493E" : "#A83B32";

      c.strokeStyle = borderColor;
      c.lineWidth = 3;
      c.strokeRect(64, 118, W - 128, H - 182);
      c.lineWidth = 1.5;
      c.strokeRect(82, 136, W - 164, H - 218);

      c.save();
      c.strokeStyle = accentMain;
      c.lineWidth = 5.5;
      c.lineCap = "round";
      c.beginPath();
      c.moveTo(255, 56);
      c.lineTo(272, 66);
      c.lineTo(W - 272, 66);
      c.lineTo(W - 255, 56);
      c.moveTo(32, 114);
      c.quadraticCurveTo(145, 118, 272, 66);
      c.moveTo(W - 32, 114);
      c.quadraticCurveTo(W - 145, 118, W - 272, 66);
      c.stroke();

      c.strokeStyle = borderColor;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(58, 124);
      c.quadraticCurveTo(W / 2, 108, W - 58, 124);
      c.stroke();
      [260, 540, W - 260].forEach((dx) => {
        c.beginPath();
        c.moveTo(dx - 28, 122);
        c.lineTo(dx - 38, 134);
        c.lineTo(dx + 38, 134);
        c.lineTo(dx + 28, 122);
        c.stroke();
      });
      c.restore();

      // 6. 签号、标签、主诗句与疗愈解读
      const textMain = isDark ? "#E2E7E8" : isSilk ? "#2B2A28" : "#1F2A2C";
      const textSub = isDark ? "#9BA7AA" : isSilk ? "#58554F" : "#4E5E61";

      c.textAlign = "center";
      c.fillStyle = textSub;
      c.font = '600 34px "Songti SC", "Noto Serif SC", "STSong", serif';
      c.fillText(`—  ${lot.numText}  —`, W / 2, 245);

      c.fillStyle = isDark ? "rgba(111,163,172,0.16)" : "rgba(56,100,108,0.11)";
      roundRect(c, W / 2 - 150, 285, 300, 56, 999);
      c.fill();
      c.fillStyle = accentMain;
      c.font = '500 28px "Songti SC", "Noto Serif SC", "STSong", serif';
      c.fillText(lot.tag, W / 2, 323);

      c.fillStyle = textMain;
      c.font = '700 64px "Songti SC", "Noto Serif SC", "STSong", serif';
      let verseY = 530;
      splitVerseLines(lot.verse).forEach((line) => {
        c.fillText(line, W / 2, verseY);
        verseY += 98;
      });

      c.strokeStyle = borderColor;
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(W / 2 - 70, verseY + 35);
      c.lineTo(W / 2 + 70, verseY + 35);
      c.stroke();

      c.fillStyle = textSub;
      c.font = '400 38px "Songti SC", "Noto Serif SC", "STSong", serif';
      let insightY = verseY + 135;
      wrapChineseText(c, lot.insight, 760).forEach((line) => {
        c.fillText(line, W / 2, insightY);
        insightY += 66;
      });

      // 7. 手工金石残缺双线朱砂印章（行者）
      const sealW = 74;
      const sealH = 120;
      const sealX = W / 2 - sealW / 2;
      const sealY = 1415;

      c.save();
      c.fillStyle = cinnabar;
      roundRect(c, sealX, sealY, sealW, sealH, 5);
      c.fill();

      c.fillStyle = isDark ? "#141819" : isSilk ? "#EAE5DC" : "#ECF1F0";
      c.fillRect(sealX + sealW - 3, sealY + 34, 3, 12);
      c.fillRect(sealX + 14, sealY + sealH - 3, 14, 3);

      c.strokeStyle = "rgba(250, 247, 242, 0.72)";
      c.lineWidth = 2;
      roundRect(c, sealX + 6, sealY + 6, sealW - 12, sealH - 12, 3);
      c.stroke();

      c.fillStyle = "#FAF7F2";
      c.font = '800 38px "Songti SC", "Noto Serif SC", "STSong", serif';
      c.fillText("行", W / 2, sealY + 50);
      c.fillText("者", W / 2, sealY + 98);
      c.restore();

      c.fillStyle = isDark ? "rgba(226,231,232,0.52)" : "rgba(78,94,97,0.72)";
      c.font = '400 26px "Songti SC", "Noto Serif SC", "STSong", serif';
      c.fillText("xingzheji.com · 行者记", W / 2, 1595);

      offCanvas.toBlob((blob) => {
        if (currentPosterBlobUrl) URL.revokeObjectURL(currentPosterBlobUrl);
        if (blob) {
          currentPosterBlobUrl = URL.createObjectURL(blob);
          callback(currentPosterBlobUrl);
        } else {
          callback(offCanvas.toDataURL("image/png"));
        }
      }, "image/png");
    }

    function splitVerseLines(verse) {
      const raw = verse.split(/(?<=[，。？！；])/).map((s) => s.trim()).filter(Boolean);
      if (raw.length > 1) return raw;
      if (verse.length > 12) {
        const mid = Math.ceil(verse.length / 2);
        return [verse.slice(0, mid), verse.slice(mid)];
      }
      return [verse];
    }
    function wrapChineseText(context, text, maxWidth) {
      const lines = [];
      let currentLine = "";
      for (let i = 0; i < text.length; i++) {
        const testLine = currentLine + text[i];
        if (context.measureText(testLine).width > maxWidth && currentLine.length > 0) {
          lines.push(currentLine);
          currentLine = text[i];
        } else {
          currentLine = testLine;
        }
      }
      if (currentLine) lines.push(currentLine);
      return lines;
    }

    function roundRect(ctx2d, x, y, w, h, r) {
      ctx2d.beginPath();
      ctx2d.moveTo(x + r, y);
      ctx2d.arcTo(x + w, y, x + w, y + h, r);
      ctx2d.arcTo(x + w, y + h, x, y + h, r);
      ctx2d.arcTo(x, y + h, x, y, r);
      ctx2d.arcTo(x, y, x + w, y, r);
      ctx2d.closePath();
    }

    savePosterBtn.addEventListener("click", () => {
      if (!state.currentLot) return;
      SoundEngine.init();
      triggerVibrate(20);
      generateSongPoster(state.currentLot, (posterUrl) => {
        posterPreviewImg.src = posterUrl;
        downloadPosterLink.href = posterUrl;
        downloadPosterLink.download = `xingzhe-lot-${state.currentLot.id}.png`;
        posterModal.classList.remove("hidden");
      });
    });

    function closePosterModal() {
      posterModal.classList.add("hidden");
    }

    closePosterBtn.addEventListener("click", closePosterModal);
    posterBackdrop.addEventListener("click", closePosterModal);
  }

  // ==================== 6. TAB 3：4-7-8 呼吸光球 + 颂钵正念 ====================
  function stopBreathing(silent = false) {
    const b = state.breath;
    b.isRunning = false;
    b.phase = "idle";
    if (b.timerId) {
      clearInterval(b.timerId);
      b.timerId = null;
    }

    const orb = document.getElementById("breathOrb");
    const phaseLabel = document.getElementById("breathPhaseLabel");
    const timerNum = document.getElementById("breathTimerNum");
    const guideSub = document.getElementById("breathGuideSub");
    const progressText = document.getElementById("roundProgressText");
    const btnText = document.getElementById("breathBtnText");

    if (orb) {
      orb.className = "breath-orb idle";
      orb.setAttribute("data-phase", "idle");
    }
    if (phaseLabel) phaseLabel.textContent = "准备静心";
    if (timerNum) timerNum.textContent = "4 · 7 · 8";
    if (guideSub) guideSub.textContent = "轻触下方按钮开启";
    if (progressText) progressText.textContent = `待启 · 共 ${b.totalRounds} 轮`;
    if (btnText) btnText.textContent = "开始呼吸";

    if (!silent) triggerVibrate(15);
  }

  function initBreathModule() {
    const roundChips = document.querySelectorAll(".round-chip");
    const orb = document.getElementById("breathOrb");
    const phaseLabel = document.getElementById("breathPhaseLabel");
    const timerNum = document.getElementById("breathTimerNum");
    const guideSub = document.getElementById("breathGuideSub");
    const progressText = document.getElementById("roundProgressText");
    const toggleBtn = document.getElementById("breathToggleBtn");
    const btnText = document.getElementById("breathBtnText");

    const PHASES = [
      { key: "inhale", label: "鼻吸", sub: "缓缓吸满清气", duration: 4, freq: 432 },
      { key: "hold", label: "屏息", sub: "温和停驻片刻", duration: 7, freq: 528 },
      { key: "exhale", label: "口呼", sub: "沉沉吐尽浊气", duration: 8, freq: 396 }
    ];

    roundChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        if (state.breath.isRunning) stopBreathing(true);
        roundChips.forEach((c) => c.classList.remove("active"));
        chip.classList.add("active");
        state.breath.totalRounds = parseInt(chip.getAttribute("data-rounds"), 10) || 3;
        progressText.textContent = `待启 · 共 ${state.breath.totalRounds} 轮`;
        triggerVibrate(12);
      });
    });

    function startBreathing() {
      SoundEngine.init();
      const b = state.breath;
      b.isRunning = true;
      b.currentRound = 1;
      btnText.textContent = "结束调息";
      triggerVibrate(25);

      let phaseIndex = 0;

      function enterPhase(idx) {
        const p = PHASES[idx];
        b.phase = p.key;
        b.remainingSec = p.duration;

        orb.className = `breath-orb ${p.key}`;
        orb.setAttribute("data-phase", p.key);
        phaseLabel.textContent = p.label;
        timerNum.textContent = String(b.remainingSec);
        guideSub.textContent = p.sub;
        progressText.textContent = `第 ${b.currentRound} / ${b.totalRounds} 轮 · 剩余 ${b.totalRounds - b.currentRound + 1} 轮`;

        SoundEngine.playSingingBowl(p.freq, p.key === "exhale" ? 4.8 : 3.4);
        triggerVibrate(18);
      }

      enterPhase(phaseIndex);

      b.timerId = setInterval(() => {
        if (!b.isRunning) return;

        b.remainingSec -= 1;
        if (b.remainingSec > 0) {
          timerNum.textContent = String(b.remainingSec);
          return;
        }

        phaseIndex += 1;
        if (phaseIndex < PHASES.length) {
          enterPhase(phaseIndex);
        } else if (b.currentRound < b.totalRounds) {
          b.currentRound += 1;
          phaseIndex = 0;
          enterPhase(phaseIndex);
        } else {
          completeAllRounds();
        }
      }, 1000);
    }

    function completeAllRounds() {
      const total = state.breath.totalRounds;
      stopBreathing(true);
      SoundEngine.playSingingBowl(528, 5.2);
      triggerVibrate([30, 60, 40]);

      phaseLabel.textContent = "调息圆满";
      timerNum.textContent = "心安";
      guideSub.textContent = `已完成 ${total} 轮 4-7-8 呼吸`;
      progressText.textContent = "气息已平 · 愿君自在";
    }

    toggleBtn.addEventListener("click", () => {
      if (state.breath.isRunning) {
        stopBreathing(false);
      } else {
        startBreathing();
      }
    });
  }

  // ==================== 7. 注册 PWA Service Worker ====================
  function registerPWA() {
    if ("serviceWorker" in navigator) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }
  }

  // ==================== 8. 应用初始化入口 ====================
  document.addEventListener("DOMContentLoaded", () => {
    initGlobalControls();
    initFurnaceModule();
    initLotsModule();
    initBreathModule();
    registerPWA();
  });
})();
