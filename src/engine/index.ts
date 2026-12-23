// Pure-TypeScript Simulation Engine Public Barrel (ZERO DOM / Canvas / Audio imports).

export {
  createInitialState,
  dispatchAction,
  stepSimulation,
  consumeEvents,
  buildDebugSnapshot,
  cloneGameState,
} from './simulation';

export {
  TIMER_EPS,
  normalizeSeed,
  nextUint32,
  nextFloat,
  nextRange,
  nextInt,
  nextChance,
  pickOne,
  weightedPick,
  shuffle,
  allocateId,
  type RngResult,
  type WeightedEntry,
} from './rng';

export {
  OBSTACLE_MARGIN_PX,
  CORNER_EPSILON_PX,
  buildVenueObstacles,
  computePath,
  hasLineOfSight,
  type ObstacleRect,
} from './navigation';

export {
  computeWaitressSpeed,
  createInitialWaitressState,
  hasFreeHand,
  countCarryKind,
  findCarryIndex,
  removeCarryAt,
  removeAllCarryKind,
  enqueueWaitressTask,
  pruneWaitressQueueTarget,
  pruneInvalidWaitressTasks,
  countUncommittedMenusAtTail,
  hasPendingTicketAtTail,
  stepWaitress,
} from './pathfinding';

export * from './roomFeatures';

export {
  createInitialTables,
  computeMoodTier,
  computeLineDecayRate,
  computeSeatedDecayRate,
  applyPartyHeartDelta,
  triggerAngryWalkout,
  insertPartyIntoWaitingQueue,
  removeFromWaitingQueue,
  syncQueueSlotTargets,
  evaluateSeatingPreview,
  seatParty,
  deliverMenuToWaitingParty,
  deliverDishToTable,
  clearDirtyTable,
  interactWithTable,
  catchEscapingSkip,
  stepWaveSpawner,
  stepCustomers,
  type SeatingPreviewResult,
} from './customers';

export {
  CHEF_GLIDE_SPEED_PX,
  SLINGSHOT_FLIGHT_DURATION_SEC,
  createInitialKitchenState,
  createInitialStationsState,
  dropTicketsOnOrderWheel,
  pickUpCookedDish,
  cleanupOrphanedKitchenOrders,
  stepKitchen,
  stepStations,
  pickUpCoffee,
  pickUpMenu,
  pickUpSnack,
  activateJukebox,
  dumpAtDishBin,
  type KitchenStepHooks,
} from './kitchen';

export {
  createInitialHazards,
  createInitialHelperBot,
  getInitialHazardTimers,
  getStationCycleDuration,
  isStationDisabled,
  applyStationBomb,
  stepDisabledStations,
  spawnSpillAtAnchor,
  spawnSpillNearTable,
  cleanSpill,
  spawnRocketWarning,
  shieldRocketWarning,
  spawnPaparazziForVip,
  handleTapPaparazzi,
  spawnVipBossAttack,
  handleTapBossAttack,
  triggerBaronCrumbTableWreck,
  stepHazards,
  type HazardStepHooks,
} from './hazards';

export {
  FULL_HEART_TIP_THRESHOLD_DELTA,
  createEmptyScoreBreakdown,
  createInitialActionChain,
  createInitialColorChain,
  createInitialObjective,
  isChainableAction,
  recomputeTotalScore,
  computeStarsForScore,
  syncStarsAndEmitCrossings,
  awardChainableAction,
  computeHeartTip,
  awardCheckCollected,
  awardSkipCaught,
  awardColorMatch,
  awardHazardBonus,
  applyWalkoutPenalty,
  syncLiveObjectiveState,
  recordPartyServedForObjective,
  recordCoffeeServedForObjective,
  recordSnackServedForObjective,
  recordSpillCleanedForObjective,
  recordRocketShieldedForObjective,
  recordWalkoutForObjective,
  finalizeShift,
} from './scoring';

export { goalOutOfReach, groupsLeft } from './goals';
