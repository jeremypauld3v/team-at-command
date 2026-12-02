import type { AgentAvatar, AgentProfile, OfficeTheme } from '../../../shared/types';
import { gridToIso, ISO_WORLD_H, ISO_WORLD_W, type FacingDir, type GridPoint } from './isometric';
import type { ResolvedWeather } from './sprites';

export type IdlePose =
  | 'none'
  | 'coffee'
  | 'sleep'
  | 'gym_weights'
  | 'gym_treadmill'
  | 'chat';

const INK = '#160f0a';

/** Crisp integer-snapped pixel rectangle with optional 1px dark outline */
function pRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  outline = false
) {
  const rx = Math.round(x);
  const ry = Math.round(y);
  const rw = Math.round(w);
  const rh = Math.round(h);
  if (outline) {
    ctx.fillStyle = INK;
    ctx.fillRect(rx - 1, ry - 1, rw + 2, rh + 2);
  }
  ctx.fillStyle = fill;
  ctx.fillRect(rx, ry, rw, rh);
}

export function drawPixelCharacter(
  ctx: CanvasRenderingContext2D,
  params: {
    id?: string;
    name: string;
    avatar: AgentAvatar;
    gx: number;
    gy: number;
    waypoints?: GridPoint[];
    facing: FacingDir;
    status: AgentProfile['status'];
    idlePose?: IdlePose;
    speech?: string;
    idleSpeech?: string;
    carryingItem?: string | null;
    progress?: number;
    jumpProgress?: number;
    isWalking: boolean;
    isSelected: boolean;
    isBoss?: boolean;
    skipOverlay?: boolean;
    time: number;
  }
) {
  const {
    id = 'bot',
    name,
    avatar,
    gx,
    gy,
    waypoints = [],
    facing,
    status,
    idlePose = 'none',
    speech,
    idleSpeech,
    carryingItem,
    progress = 0,
    jumpProgress = 0,
    isWalking,
    isSelected,
    isBoss = false,
    time,
  } = params;

  const isSleeping = !isWalking && status === 'idle' && idlePose === 'sleep' && !isBoss;
  const isTreadmill = !isWalking && status === 'idle' && idlePose === 'gym_treadmill' && !isBoss;
  const isWeights = !isWalking && status === 'idle' && idlePose === 'gym_weights' && !isBoss;
  const isCoffee = !isWalking && status === 'idle' && idlePose === 'coffee' && !isBoss;
  const isChatting = !isWalking && status === 'idle' && idlePose === 'chat' && !isBoss;

  const zLift = isSleeping ? 11 : isTreadmill ? 5.5 : 0;
  const p = gridToIso(gx, gy, zLift);
  const seed = (id.charCodeAt(0) * 173 + id.length * 41) % 3000;

  // Dotted pixel floor path preview when actively walking on a real task/handoff
  if (isWalking && waypoints.length > 0 && status !== 'idle') {
    ctx.save();
    ctx.strokeStyle = isBoss ? 'rgba(251, 191, 36, 0.55)' : 'rgba(45, 212, 191, 0.48)';
    ctx.lineWidth = 2;
    ctx.setLineDash([3, 5]);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (const wp of waypoints) {
      const wpt = gridToIso(wp.gx, wp.gy, 1);
      ctx.lineTo(wpt.x, wpt.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  const x = Math.round(p.x);
  const y = Math.round(p.y);

  // SPECIAL POSE: COZY HORIZONTAL SLEEPING IN NAP POD!
  if (isSleeping) {
    ctx.save();
    ctx.translate(x, y);
    const breath = Math.floor((time + seed) / 950) % 2;

    // Head on pillow (top-left of pod)
    pRect(ctx, -15, -13, 13, 12, avatar.skin, true);
    // Hair cap
    pRect(ctx, -16, -15, 15, 5, avatar.hair, true);
    // Peaceful closed pixel eyes (- -)
    pRect(ctx, -12, -8, 3, 1, INK);
    pRect(ctx, -7, -8, 3, 1, INK);
    pRect(ctx, -13, -6, 2, 1, 'rgba(244, 114, 128, 0.45)');

    // Tucked torso & cozy blanket breathing gently
    pRect(ctx, -3, -9 - breath, 18, 11 + breath, avatar.shirt, true);
    pRect(ctx, 1, -8 - breath, 15, 10 + breath, avatar.accent, true);
    pRect(ctx, 3, -7 - breath, 11, 3, 'rgba(255,255,255,0.22)');

    ctx.restore();
    if (!params.skipOverlay) {
      drawPixelCharacterOverlay(ctx, {
        id,
        name,
        gx,
        gy,
        zLift,
        status,
        idlePose,
        speech,
        idleSpeech,
        progress,
        jumpProgress: 0,
        isWalking: false,
        isSelected,
        isBoss,
        time,
      });
    }
    return;
  }

  const jumpOffset = jumpProgress > 0 ? Math.round(Math.sin(jumpProgress * Math.PI) * 14) : 0;
  const runOrWalk = isWalking || isTreadmill;
  const stepFrame = runOrWalk ? Math.floor((time + seed) / (isTreadmill ? 85 : 115)) % 4 : 0;
  const stride = stepFrame === 1 ? 3 : stepFrame === 3 ? -3 : 0;

  // Gym curl cycle (0: down, 1: mid, 2: top curl, 3: mid)
  const gymPhase = isWeights ? Math.floor((time + seed) / 340) % 4 : 0;
  const gymLift = gymPhase === 2 ? -6 : gymPhase === 1 || gymPhase === 3 ? -3 : 0;
  const gymSquat = gymPhase === 2 ? 1 : 0;

  const bob = runOrWalk
    ? stepFrame % 2 === 1
      ? -2
      : 0
    : status === 'working'
      ? Math.floor((time + seed) / 140) % 2 === 0
        ? -1
        : 0
      : gymSquat;

  // Ground Selection / Boss / Approval Aura
  if (isSelected || isBoss || status === 'waiting_approval') {
    const pulse = 1 + Math.sin(time * 0.007) * 0.08;
    ctx.save();
    ctx.strokeStyle = status === 'waiting_approval' ? '#f97316' : isBoss ? '#fbbf24' : '#2dd4bf';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(x, y + 1, 15 * pulse, 7.5 * pulse, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Stepped Pixel Contact Shadow
  pRect(ctx, x - 10, y - 2, 20, 6, 'rgba(14, 9, 6, 0.34)');
  pRect(ctx, x - 7, y - 4, 14, 10, 'rgba(14, 9, 6, 0.2)');

  ctx.save();
  ctx.translate(x, y - jumpOffset);
  const by = -32 + bob;

  // 1. Pixel Legs + White-Soled Sneakers
  const leftLegY = by + 20 + stride;
  const rightLegY = by + 20 - stride;
  // Left leg
  pRect(ctx, -6, leftLegY, 5, 9, avatar.pants, true);
  pRect(ctx, -7, leftLegY + 7, 6, 3, '#231f1c', true);
  pRect(ctx, -7, leftLegY + 9, 6, 1, '#f8fafc');
  // Right leg
  pRect(ctx, 1, rightLegY, 5, 9, avatar.pants, true);
  pRect(ctx, 1, rightLegY + 7, 6, 3, '#231f1c', true);
  pRect(ctx, 1, rightLegY + 9, 6, 1, '#f8fafc');

  // 2. Crisp Pixel-Shaded Torso + Hoodie/Tie/Collar Detail
  pRect(ctx, -8, by + 7, 16, 14, avatar.shirt, true);
  // Left pixel highlight & right pixel shadow
  pRect(ctx, -8, by + 7, 4, 13, 'rgba(255, 255, 255, 0.16)');
  pRect(ctx, 4, by + 7, 4, 13, 'rgba(0, 0, 0, 0.2)');
  // Center accent tie / hoodie zip
  pRect(ctx, -2, by + 9, 4, 10, avatar.accent);
  // Crisp white pixel collar
  pRect(ctx, -4, by + 7, 3, 2, '#f8f5ef');
  pRect(ctx, 1, by + 7, 3, 2, '#f8f5ef');

  // 3. Multi-Pose Pixel Arms + Props!
  const typingTick = status === 'working' ? (Math.floor((time + seed) / 85) % 2 === 0 ? -2 : 2) : 0;
  const chatGesture = isChatting ? (Math.floor((time + seed) / 260) % 2 === 0 ? -2 : 1) : 0;
  const sipUp = isCoffee && (time + seed) % 4200 < 1200 ? -4 : 0;

  const leftArmY =
    by +
    8 +
    (runOrWalk ? -stride : status === 'working' ? typingTick : isWeights ? gymLift : chatGesture);
  const rightArmY =
    by +
    8 +
    (runOrWalk
      ? stride
      : status === 'working'
        ? -typingTick
        : isWeights
          ? gymLift
          : isCoffee
            ? sipUp
            : -chatGesture);

  // Left arm & pixel hand
  pRect(ctx, -12, leftArmY, 4, 9, avatar.shirt, true);
  pRect(ctx, -12, leftArmY + 8, 4, 3, avatar.skin, true);
  // Right arm & pixel hand
  pRect(ctx, 8, rightArmY, 4, 9, avatar.shirt, true);
  pRect(ctx, 8, rightArmY + 8, 4, 3, avatar.skin, true);

  // PROP A: Dumbbell Weights in Both Hands (`gym_weights`)
  if (isWeights) {
    const drawDumbbell = (dx: number, dy: number) => {
      pRect(ctx, dx - 4, dy, 8, 2, '#94a3b8', true);
      pRect(ctx, dx - 5, dy - 2, 3, 6, '#38bdf8', true);
      pRect(ctx, dx + 2, dy - 2, 3, 6, '#38bdf8', true);
    };
    drawDumbbell(-10, leftArmY + 9);
    drawDumbbell(10, rightArmY + 9);
  }
  // PROP B: Handoff Deliverable Folder / Patch
  else if (carryingItem) {
    const lower = carryingItem.toLowerCase();
    const isBug = lower.includes('bug') || lower.includes('fail');
    const isPatch = lower.includes('patch');
    const col = isBug ? '#ef4444' : isPatch ? '#10b981' : '#f59e0b';
    pRect(ctx, 9, rightArmY + 4, 12, 9, col, true);
    pRect(ctx, 11, rightArmY + 6, 8, 2, '#fffbeb');
    pRect(ctx, 11, rightArmY + 9, 5, 2, '#fffbeb');
  }
  // PROP C: Steaming Ceramic Espresso Mug (`coffee`)
  else if (isCoffee) {
    const mx = 9;
    const my = rightArmY + 5;
    pRect(ctx, mx, my, 6, 6, '#faf6ef', true);
    pRect(ctx, mx + 1, my + 1, 4, 2, '#6f4e37');
    pRect(ctx, mx + 6, my + 1, 2, 4, '#faf6ef', true);
    // Rising pixel steam wisps
    const steamOff = Math.floor((time + seed) / 220) % 3;
    pRect(ctx, mx + 2, my - 3 - steamOff, 2, 2, 'rgba(255, 255, 255, 0.75)');
    pRect(ctx, mx + 4, my - 6 - steamOff, 2, 2, 'rgba(255, 255, 255, 0.45)');
  }

  // 4. Crisp Pixel Art Head + Rim Shading
  pRect(ctx, -9, by - 10, 18, 16, avatar.skin, true);
  pRect(ctx, 4, by - 9, 5, 14, 'rgba(120, 62, 32, 0.16)');
  // Screen light reflection on face when actively coding!
  if (status === 'working') {
    pRect(ctx, -8, by - 6, 12, 10, 'rgba(94, 234, 212, 0.14)');
  }

  // 5. Pixel Eyes + Catchlights + Expressions
  if (facing === 'se' || facing === 'sw') {
    const ex = facing === 'se' ? 2 : -2;
    const blinking = (time + seed) % 3400 < 120;

    // Pixel Rosy Cheeks
    pRect(ctx, -7 + ex, by + 1, 3, 2, 'rgba(244, 114, 128, 0.38)');
    pRect(ctx, 4 + ex, by + 1, 3, 2, 'rgba(244, 114, 128, 0.38)');

    if (blinking) {
      pRect(ctx, -5 + ex, by - 2, 3, 1, INK);
      pRect(ctx, 2 + ex, by - 2, 3, 1, INK);
    } else {
      // Crisp 3x4 pixel eyes + 1x1 white catchlight
      pRect(ctx, -5 + ex, by - 4, 3, 4, '#18110c');
      pRect(ctx, 2 + ex, by - 4, 3, 4, '#18110c');
      pRect(ctx, -5 + ex, by - 4, 1, 1, '#ffffff');
      pRect(ctx, 2 + ex, by - 4, 1, 1, '#ffffff');
    }

    // Pixel Mouth (open happy talk frame when chatting!)
    if (isChatting && Math.floor((time + seed) / 210) % 2 === 0) {
      pRect(ctx, -1 + ex, by + 2, 3, 2, '#9a3412');
    } else if (isWeights && gymPhase === 2) {
      pRect(ctx, -2 + ex, by + 2, 4, 1, INK);
    } else {
      pRect(ctx, -1 + ex, by + 2, 3, 1, '#6c3e26');
    }
  }

  // 6. Multi-Style Pixel Hair + Specular Pixel Band
  pRect(ctx, -10, by - 13, 20, 6, avatar.hair, true);
  pRect(ctx, -10, by - 9, 3, 5, avatar.hair);
  pRect(ctx, 7, by - 9, 3, 5, avatar.hair);

  if (avatar.hairStyle === 'bun') {
    pRect(ctx, -4, by - 18, 8, 5, avatar.hair, true);
  } else if (avatar.hairStyle === 'bob' || avatar.hairStyle === 'curly') {
    pRect(ctx, -11, by - 9, 3, 11, avatar.hair, true);
    pRect(ctx, 8, by - 9, 3, 11, avatar.hair, true);
  } else if (avatar.hairStyle === 'spiky') {
    pRect(ctx, -7, by - 16, 4, 4, avatar.hair, true);
    pRect(ctx, -1, by - 18, 4, 5, avatar.hair, true);
    pRect(ctx, 5, by - 16, 4, 4, avatar.hair, true);
  }
  // Pixel hair shine highlight
  pRect(ctx, -6, by - 12, 7, 2, 'rgba(255, 255, 255, 0.25)');

  // 7. Pixel Accessories (Glasses / Headphones / Cap)
  if (avatar.accessory === 'glasses' && (facing === 'se' || facing === 'sw')) {
    const ex = facing === 'se' ? 2 : -2;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(Math.round(-6 + ex), Math.round(by - 5), 5, 5);
    ctx.strokeRect(Math.round(1 + ex), Math.round(by - 5), 5, 5);
    pRect(ctx, -1 + ex, by - 3, 2, 1, INK);
  } else if (avatar.accessory === 'headphones') {
    pRect(ctx, -11, by - 14, 22, 2, '#f59e0b', true);
    pRect(ctx, -12, by - 7, 3, 6, '#fbbf24', true);
    pRect(ctx, 9, by - 7, 3, 6, '#fbbf24', true);
  } else if (avatar.accessory === 'cap') {
    pRect(ctx, -10, by - 14, 20, 5, avatar.accent, true);
    pRect(ctx, 1, by - 10, 10, 2, avatar.accent, true);
  }

  // Boss Golden Pixel Crown
  if (isBoss) {
    const cb = Math.floor(Math.sin(time * 0.005) * 1.5);
    pRect(ctx, -6, by - 18 + cb, 12, 4, '#fbbf24', true);
    pRect(ctx, -6, by - 21 + cb, 3, 3, '#fde047', true);
    pRect(ctx, -1, by - 22 + cb, 3, 4, '#fde047', true);
    pRect(ctx, 4, by - 21 + cb, 3, 3, '#fde047', true);
  }

  // Gym Sweat Sparkle Particle!
  if ((isWeights && gymPhase === 2) || (isTreadmill && stepFrame % 2 === 0)) {
    const sy = by - 8 - ((time * 0.015) % 5);
    pRect(ctx, 12, sy, 2, 4, '#38bdf8');
    pRect(ctx, 12, sy - 2, 2, 1, '#e0f2fe');
  }

  ctx.restore();

  if (params.skipOverlay) return;
  drawPixelCharacterOverlay(ctx, {
    id,
    name,
    gx,
    gy,
    zLift,
    status,
    idlePose,
    speech,
    idleSpeech,
    progress,
    jumpProgress,
    isWalking,
    isSelected,
    isBoss,
    time,
  });
}

export function drawPixelCharacterOverlay(
  ctx: CanvasRenderingContext2D,
  params: {
    id?: string;
    name: string;
    gx: number;
    gy: number;
    zLift?: number;
    status: AgentProfile['status'];
    idlePose?: IdlePose;
    speech?: string;
    idleSpeech?: string;
    progress?: number;
    jumpProgress?: number;
    isWalking: boolean;
    isSelected: boolean;
    isBoss?: boolean;
    time: number;
  }
) {
  const {
    id = 'bot',
    name,
    gx,
    gy,
    zLift = 0,
    status,
    idlePose = 'none',
    speech,
    idleSpeech,
    progress = 0,
    jumpProgress = 0,
    isWalking,
    isSelected,
    isBoss = false,
    time,
  } = params;

  const p = gridToIso(gx, gy, zLift);
  const seed = (id.charCodeAt(0) * 173 + id.length * 41) % 3000;
  const jumpOffset = jumpProgress > 0 ? Math.sin(jumpProgress * Math.PI) * 14 : 0;
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  const headTop = y - jumpOffset - (idlePose === 'sleep' ? 22 : 46);
  const floatY = Math.sin(time * 0.007 + seed) * 2.2;

  // Floating Zzz particles when sleeping in Nap Area!
  if (!isWalking && status === 'idle' && idlePose === 'sleep' && !isBoss) {
    ctx.font = '800 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (let z = 0; z < 3; z++) {
      const cycle = ((time * 0.018 + z * 11 + seed) % 30);
      const alpha = Math.max(0, 1 - cycle / 30);
      ctx.fillStyle = `rgba(216, 180, 254, ${alpha.toFixed(2)})`;
      ctx.fillText(z === 0 ? 'z' : 'Z', x - 8 + z * 5 + Math.sin(cycle * 0.2) * 3, headTop - cycle);
    }
  } else if (status === 'waiting_approval' || status === 'blocked') {
    pRect(ctx, x - 9, headTop - 19 + floatY, 18, 15, '#f97316', true);
    ctx.fillStyle = '#fff';
    ctx.font = '800 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('!', x, headTop - 8 + floatY);
  } else if (status === 'working') {
    pRect(ctx, x - 20, headTop - 14, 40, 7, '#181310', true);
    pRect(
      ctx,
      x - 18,
      headTop - 12,
      Math.max(4, Math.round((36 * progress) / 100)),
      3,
      '#2dd4bf'
    );
  } else if (status === 'thinking') {
    const dots = '•'.repeat((Math.floor(time / 260) % 3) + 1);
    pRect(ctx, x - 12, headTop - 18 + floatY, 24, 13, '#fffdf9', true);
    ctx.fillStyle = INK;
    ctx.font = '800 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(dots, x, headTop - 8 + floatY);
  }

  // Active Task Bubble OR Zero-Token Idle Banter Bubble!
  const activeTaskBubble =
    speech &&
    (isSelected ||
      status === 'working' ||
      status === 'handoff' ||
      status === 'meeting' ||
      status === 'waiting_approval' ||
      status === 'blocked');
  const bubbleText = activeTaskBubble ? speech : status === 'idle' && idleSpeech ? idleSpeech : '';

  if (bubbleText) {
    const isIdleBanter = !activeTaskBubble && Boolean(idleSpeech);
    const txt = bubbleText.length > 30 ? `${bubbleText.slice(0, 29)}…` : bubbleText;
    ctx.font = '700 9.5px "Plus Jakarta Sans", sans-serif';
    const tw = Math.min(196, Math.max(72, Math.round(ctx.measureText(txt).width + 16)));
    const rx = Math.max(8, Math.min(ISO_WORLD_W - 8 - tw, Math.round(x - tw / 2)));
    const ry = Math.max(8, Math.round(headTop - 36));

    // Pixel speech box + pointer tail
    pRect(ctx, rx, ry, tw, 19, isIdleBanter ? '#fef9ee' : '#ffffff', true);
    pRect(ctx, Math.min(rx + tw - 8, Math.max(rx + 6, x - 2)), ry + 19, 4, 3, '#fef9ee', true);
    ctx.fillStyle = '#1b1410';
    ctx.textAlign = 'center';
    ctx.fillText(txt, rx + tw / 2, ry + 13);
  }

  // Crisp Pixel Name Tag under feet
  ctx.font = '700 9px "Plus Jakarta Sans", sans-serif';
  const poseIcon =
    status === 'idle' && !isBoss
      ? idlePose === 'coffee'
        ? ' ☕'
        : idlePose === 'sleep'
          ? ' 💤'
          : idlePose === 'gym_weights' || idlePose === 'gym_treadmill'
            ? ' 💪'
            : idlePose === 'chat'
              ? ' 💬'
              : ''
      : '';
  const label = isBoss ? '👑 CEO' : `${name}${poseIcon}`;
  const nw = Math.round(ctx.measureText(label).width + 12);
  const ny = idlePose === 'sleep' ? y + 8 : y + 6;
  pRect(
    ctx,
    x - nw / 2,
    ny,
    nw,
    14,
    isBoss ? '#f59e0b' : isSelected ? '#14b8a6' : 'rgba(24, 19, 16, 0.92)',
    true
  );
  ctx.fillStyle = isBoss || isSelected ? '#14100d' : '#f7f1e8';
  ctx.textAlign = 'center';
  ctx.fillText(label, x, ny + 10.5);
}

/**
 * Renders hanging warm pendant fixtures + additive radial warm lighting pools across all studio zones!
 */
export function drawDynamicStudioLighting(
  ctx: CanvasRenderingContext2D,
  theme: OfficeTheme,
  weather: ResolvedWeather,
  time: number
) {
  const isCozyDark =
    theme === 'night' || theme === 'golden' || weather === 'rain' || weather === 'storm';

  const pendants: Array<{ gx: number; gy: number; radius: number; color: string }> = [
    { gx: 4.1, gy: 3.4, radius: 115, color: '253, 210, 115' }, // Build Studio center
    { gx: 12.1, gy: 3.0, radius: 95, color: '253, 224, 138' }, // Conference Room
    { gx: 2.2, gy: 9.2, radius: 96, color: '251, 191, 76' }, // Espresso Bar warm amber
    { gx: 7.1, gy: 10.4, radius: 88, color: '216, 180, 254' }, // Cozy Nap Nook lavender-gold glow
    { gx: 12.6, gy: 7.4, radius: 84, color: '125, 211, 252' }, // Studio Gym crisp sky-white light
    { gx: 13.4, gy: 11.4, radius: 92, color: '253, 224, 102' }, // CEO Banker's Lamp pool
  ];

  // 1. Draw Hanging Ceiling Pixel Pendant Fixtures
  for (const pd of pendants) {
    const top = gridToIso(pd.gx, pd.gy, 74);
    const bulb = gridToIso(pd.gx, pd.gy, 58);
    ctx.strokeStyle = 'rgba(40, 30, 22, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(bulb.x, bulb.y);
    ctx.stroke();
    pRect(ctx, bulb.x - 5, bulb.y - 3, 10, 4, '#78350f', true);
    pRect(ctx, bulb.x - 2, bulb.y + 1, 4, 3, '#fef08a');
  }

  // 2. Additive Warm Floor & Desk Light Pools
  const intensity =
    theme === 'night'
      ? 0.28
      : weather === 'storm'
        ? 0.25
        : weather === 'rain' || theme === 'golden'
          ? 0.2
          : 0.08;

  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  const flicker = 1 + Math.sin(time * 0.003) * 0.03;

  for (const pd of pendants) {
    const floorPt = gridToIso(pd.gx, pd.gy, 6);
    const r = pd.radius * (isCozyDark ? 1.12 : 0.85) * flicker;
    const grad = ctx.createRadialGradient(floorPt.x, floorPt.y, 4, floorPt.x, floorPt.y, r);
    grad.addColorStop(0, `rgba(${pd.color}, ${intensity.toFixed(3)})`);
    grad.addColorStop(0.55, `rgba(${pd.color}, ${(intensity * 0.42).toFixed(3)})`);
    grad.addColorStop(1, `rgba(${pd.color}, 0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(floorPt.x, floorPt.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Cozy Exterior Cutaway Weather Particles (Rain, Thunderstorm Flash, Snow, Sakura Breeze)
 */
export function drawWeatherAtmosphere(
  ctx: CanvasRenderingContext2D,
  weather: ResolvedWeather,
  time: number
) {
  if (weather === 'clear') return;

  ctx.save();
  if (weather === 'rain' || weather === 'storm') {
    const count = weather === 'storm' ? 68 : 44;
    ctx.strokeStyle =
      weather === 'storm' ? 'rgba(186, 230, 253, 0.42)' : 'rgba(186, 230, 253, 0.3)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const rx = ((i * 97 + time * (weather === 'storm' ? 0.22 : 0.15)) % (ISO_WORLD_W + 120)) - 60;
      const ry = ((i * 61 + time * (weather === 'storm' ? 0.52 : 0.38)) % (ISO_WORLD_H + 80)) - 40;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 6, ry + 14);
    }
    ctx.stroke();

    // Cozy subtle distant lightning flash every ~11s in storm mode
    if (weather === 'storm') {
      const cycle = time % 11500;
      if (cycle < 140 || (cycle > 210 && cycle < 290)) {
        ctx.fillStyle = 'rgba(224, 242, 254, 0.14)';
        ctx.fillRect(-60, -60, ISO_WORLD_W + 120, ISO_WORLD_H + 120);
      }
    }
  } else if (weather === 'snow') {
    for (let i = 0; i < 42; i++) {
      const sway = Math.sin(time * 0.0018 + i) * 14;
      const sx = ((i * 89 + sway + ISO_WORLD_W) % ISO_WORLD_W);
      const sy = ((i * 53 + time * 0.055) % ISO_WORLD_H);
      const sz = i % 3 === 0 ? 3 : 2;
      ctx.fillStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.fillRect(Math.round(sx), Math.round(sy), sz, sz);
    }
  } else if (weather === 'sakura') {
    for (let i = 0; i < 32; i++) {
      const sway = Math.sin(time * 0.0022 + i * 1.7) * 18;
      const sx = ((i * 103 + time * 0.045 + sway + ISO_WORLD_W) % ISO_WORLD_W);
      const sy = ((i * 67 + time * 0.05) % ISO_WORLD_H);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(249, 168, 212, 0.78)' : 'rgba(251, 207, 232, 0.72)';
      ctx.fillRect(Math.round(sx), Math.round(sy), 4, 3);
    }
  }
  ctx.restore();
}
