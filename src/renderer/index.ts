// M3 2014 Classic Inked Canvas 2D Art & Hit-Test Renderer — Barrel Exports (Acyclic DAG)

export {
  clientRectToWorld,
  clientToWorld,
  computeViewport,
  getBackingStoreSize,
  isValidViewport,
  worldRectToClient,
  worldToClient,
} from './viewport';

export {
  getInteractiveBounds,
  getQueueBadgeWorldPos,
  getStaticAvoidCenters,
  getWorldInteractiveEntries,
  hitTestWorld,
  resolveQueueBadgePositions,
} from './hitTest';
export type { WorldHitEntry } from './hitTest';

export {
  clampAlpha,
  drawCelShape,
  drawChromeBevel,
  drawCoffeeMug,
  drawColorblindBadge,
  drawDishIllustration,
  drawInkedRoundedRect,
  drawNeonGlow,
  drawRadialTimerRing,
  drawShadowEllipse,
  drawSteamWisps,
  getSeatColorVisual,
  lerpHexColor,
  lerpSeatVisual,
  parseHexRgb,
  posMod1,
  resolveVenuePalette,
  traceRoundedRectPath,
  withSavedContext,
} from './palette';
export type {
  CelShapeOptions,
  DishIllustrationOptions,
  InkedRectOptions,
  ResolvedVenuePalette,
  SeatVisualToken,
} from './palette';

export {
  drawCookie,
  drawCookieUpperBody,
  drawDragPartyGhost,
  drawFlo,
  drawPaparazzi,
  drawSeatedPartyMembers,
  drawSlingshotProjectiles,
  drawStandingParty,
  drawVipBossAttack,
  resolvePartyMoodFlags,
} from './characterRenderer';
export type { PartyRenderOptions } from './characterRenderer';

export {
  drawBoothComposite,
  drawDinerBackLayer,
  drawDisabledStationOverlays,
  drawDishBinStation,
  drawFloorSpills,
  drawHelperBot,
  drawJukeboxStation,
  drawPodiumStation,
  drawRocketWarnings,
  isPartySeatedAtBooth,
  renderStorefrontBackdrop,
} from './layoutRenderer';
export type { BoothSeatVisualMap } from './layoutRenderer';

export {
  createEffectsPool,
  drawActionQueueOverlay,
  drawEffectsPool,
  drawHeartMeters,
  drawPowerOutageVignette,
  drawSelectionAndDragOverlays,
  drawSpeechBubbles,
  getEffectsPoolCounts,
  getTableShakeOffset,
  ingestGameEvents,
  MAX_BANNERS,
  MAX_FLYING_COINS,
  MAX_PARTICLES,
  MAX_POPUPS,
  MAX_SHOCKWAVES,
  resetEffectsPool,
  stepEffectsPool,
} from './effectsRenderer';
export type {
  EffectsPool,
  EffectsPoolCounts,
  ParticleKind,
  PooledBanner,
  PooledFlyingCoin,
  PooledParticle,
  PooledPopup,
  PooledShockwave,
  TableShakeEntry,
} from './effectsRenderer';

export { CanvasRenderer } from './CanvasRenderer';
