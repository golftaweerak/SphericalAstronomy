(function () {
  'use strict';

  const catalogs = window.SphericalCatalogs;
  const astro = window.SphericalAstronomy;
  const sphere3dMod = window.SphericalSphere3D;
  const chartsMod = window.SphericalCharts;
  const lessonsQuizMod = window.SphericalLessonsQuiz;
  const MathRender = window.SphericalMath || null;

  if (!catalogs || !astro || !sphere3dMod || !chartsMod || !lessonsQuizMod) {
    console.error('Missing required Spherical Astronomy modules.');
    return;
  }

  const {
    STORAGE_KEY_STARS,
    STORAGE_KEY_THEME,
    hmsToDeg,
    dmsToDeg,
    BUILTIN_STARS,
    LOCATION_PRESETS,
    PLANET_CATALOG,
    SKY_STARS,
    CONSTELLATIONS,
    FEATURED_3D_CONSTELLATIONS,
    DEFAULT_3D_CONSTELLATIONS,
    BUILTIN_BY_SKYKEY,
    findConstellationForKey
  } = catalogs;

  const {
    DEG2RAD,
    RAD2DEG,
    NGP_RA_DEG,
    NGP_DEC_DEG,
    clamp,
    utcMsFromParts,
    mod360,
    pad2,
    degToHmsParts,
    degToDmsParts,
    formatHms,
    formatHmsTex,
    formatSignedDms,
    formatAzDms,
    formatHoursToClock,
    compassLabel,
    compassShort,
    computeRefractionDeg,
    computeApparentRefractionDeg,
    gmstFromJd,
    eclipticToEq,
    eqToEcliptic,
    eqToGalacticJ2000,
    galacticToEqJ2000,
    computeAirmass,
    computeParallacticSigned,
    computeAngularSeparation,
    solarCoordsAtJd,
    lunarCoordsAtJd,
    eqToHorizVector,
    horizToEq,
    precessJ2000ToDate,
    precessDateToJ2000,
    planetEqAtJd,
    computeMoonLitAngleDeg,
    parseSkyParams,
    serializeSkyParams
  } = astro;

  const RESERVED_STAR_IDS = new Set([
    'sun', 'moon', 'manual',
    ...PLANET_CATALOG.map((p) => p.id),
    ...BUILTIN_STARS.map((s) => s.id)
  ]);

  let customStars = [];
  try {
    const rawStars = localStorage.getItem(STORAGE_KEY_STARS);
    if (rawStars) {
      const parsed = JSON.parse(rawStars);
      if (Array.isArray(parsed)) {
        customStars = parsed
          .filter((s) =>
            s &&
            typeof s.id === 'string' &&
            s.id.trim().length > 0 &&
            !RESERVED_STAR_IDS.has(s.id) &&
            typeof s.name === 'string' &&
            s.name.trim().length > 0 &&
            Number.isFinite(s.raDeg) &&
            Number.isFinite(s.decDeg)
          )
          .map((s) => ({
            id: s.id.trim(),
            name: s.name.trim().slice(0, 80),
            meta: typeof s.meta === 'string' ? s.meta.slice(0, 80) : 'ดาวที่บันทึกเอง',
            raDeg: mod360(s.raDeg),
            decDeg: clamp(s.decDeg, -90, 90)
          }));
      }
    }
  } catch (_e) {
    customStars = [];
  }

  let lastPlanetCardRenderTs = 0;

  const state = {
    activeTab: 'gui', // 'gui' | 'allsky' | 'analysis'
    allSkySubMode: 'allsky', // 'allsky' | 'polarishunt'
    polarisHunt: {
      latDeg: 15,
      lstHours: 7.0,
      showConstellations: false,
      showHopping: false,
      showAltitude: false,
      rulerActive: false
    },
    skyColorMode: 'dark', // 'dark' | 'white'
    skyMagLimit: 6.0,
    skyShowConstLines: true,
    skyShowConstNames: true,
    skyShowStarNames: true,
    skyShowGrid: true,
    skyShowMeridian: true,
    skyShowCardinals: true,
    skyShowEq: true,
    skyShowEcl: true,
    skyShowSolar: true,
    convDir: 'eq2horiz', // 'eq2horiz' | 'horiz2eq'
    revAzDeg: 180.0,
    revAltDeg: 45.0,
    selectedStarId: 'betelgeuse',
    targetHidden: false,
    customTargetLabel: '',
    customInspectVmag: null,
    highlightedConstName: '',
    locationId: 'bangkok',
    inputFormat: 'hms',
    timeMode: 'clock',
    raDeg: hmsToDeg(5, 55, 10.31),
    decDeg: dmsToDeg(1, 7, 24, 25.42),
    latDeg: 13.7563,
    lonDeg: 100.5018,
    dateStr: '',
    timeStr: '21:00:00',
    tzOffset: 7,
    directLstDeg: 120.0,
    useRefraction: false,
    usePrecession: true,
    simSpeed: 'normal', // 'normal' | 'fast' | 'sidereal_day'
    dayStepAccum: 0,

    // Computed target values
    jd: 0,
    gmstDeg: 0,
    lstDeg: 0,
    effRaDeg: hmsToDeg(5, 55, 10.31),
    effDecDeg: dmsToDeg(1, 7, 24, 25.42),
    haDeg: 0,
    altGeomDeg: 0,
    refractionDeg: 0,
    altAppDeg: 0,
    altDeg: 0, // active displayed altitude (geom or apparent)
    azDeg: 0,
    starVec: { x: 0, y: 0, z: 1 },

    // Solar state
    obliquityDeg: 23.4393,
    sunLambdaDeg: 0,
    sunRaDeg: 0,
    sunDecDeg: 0,
    sunAzDeg: 0,
    sunAltDeg: 0,
    sunVec: { x: 1, y: 0, z: 0 },

    // Lunar state
    moonLambdaDeg: 0,
    moonBetaDeg: 0,
    moonRaDeg: 0,
    moonDecDeg: 0,
    moonAzDeg: 0,
    moonAltDeg: 0,
    moonVec: { x: 0, y: -1, z: 0 },
    moonElongDeg: 0,
    moonPhaseAngle360: 0,
    moonIllumFrac: 0.5,
    moonAgeDays: 14.7,
    moonPhaseName: '',

    // 3D Camera & Layer Toggles (Clean default preset)
    camAz: 132 * DEG2RAD,
    camEl: 24 * DEG2RAD,
    camZoom: 1.0,
    showHorizArcs: true,
    showEqArcs: false,
    showDiurnal: true,
    showEcliptic: true,
    showCE: true,
    showHorizonDisc: true,
    showPoleAxis: true,
    showMeridianZenith: true,
    showSunMoon: true,
    showSphTriangle: false,
    showPlanets: false,
    showAllStars: false,
    showVisZones: false,
    showGalactic: false,
    showSepArc3D: false,
    sepObjA: 'vega',
    sepObjB: 'altair',
    activeLessonIdx: 0,
    blindWhiteMode: true,
    blindRevealed: false,
    showAnalemma: false,
    planets: [],
    allStarsPos: [],
    coordPos: 'above',
    sphereViewMode: 'outside',
    showInsideObjectLabels: true,
    milkyWayBrightness: 0.65,
    sphereShapeMode: 'full',
    insideAz: 180 * DEG2RAD,
    insideAlt: 25 * DEG2RAD,
    show3DConstellations: false,
    show3DConstLines: true,
    show3DConstNames: true,
    show3DConstStarNames: true,
    selected3DConstellations: new Set(DEFAULT_3D_CONSTELLATIONS || []),
    theme: 'light',

    // Animation state
    isPlaying: false,
    timeDirection: 1,
    timeRateMult: 1,
    subSecMs: 0
  };

  // DOM Elements
  const el = {
    sidebarToggleBtn: document.getElementById('sidebarToggleBtn'),
    sidebarCloseBtn: document.getElementById('sidebarCloseBtn'),
    sidebarBackdrop: document.getElementById('sidebarBackdrop'),
    mobileOpenSidebarBtn: document.getElementById('mobileOpenSidebarBtn'),
    mobilePlayBtn: document.getElementById('mobilePlayBtn'),

    themeToggleBtn: document.getElementById('themeToggleBtn'),
    themeToggleIcon: document.getElementById('themeToggleIcon'),
    themeToggleLabel: document.getElementById('themeToggleLabel'),
    shareLinkBtn: document.getElementById('shareLinkBtn'),
    openGuideBtn: document.getElementById('openGuideBtn'),
    guideDialog: document.getElementById('guideDialog'),
    appToast: document.getElementById('appToast'),

    sphereLayersBtn: document.getElementById('sphereLayersBtn'),
    sphereLayersPopover: document.getElementById('sphereLayersPopover'),
    sphDetailsPopover: document.getElementById('sphDetailsPopover'),
    sphereLayersBadge: document.getElementById('sphereLayersBadge'),
    sphereConstBtn: document.getElementById('sphereConstBtn'),
    sphereConstPopover: document.getElementById('sphereConstPopover'),
    sphereConstBadge: document.getElementById('sphereConstBadge'),
    chkShow3DConstellations: document.getElementById('chkShow3DConstellations'),
    chk3DConstLines: document.getElementById('chk3DConstLines'),
    chk3DConstNames: document.getElementById('chk3DConstNames'),
    chk3DConstStarNames: document.getElementById('chk3DConstStarNames'),
    btn3DConstAll: document.getElementById('btn3DConstAll'),
    btn3DConstNone: document.getElementById('btn3DConstNone'),
    const3DList: document.getElementById('const3DList'),
    viewModeOutsideBtn: document.getElementById('viewModeOutsideBtn'),
    viewModeInsideBtn: document.getElementById('viewModeInsideBtn'),
    viewModeNcpEarthBtn: document.getElementById('viewModeNcpEarthBtn'),
    sphereShapeSwitch: document.getElementById('sphereShapeSwitch'),
    sphFirstTimeTip: document.getElementById('sphFirstTimeTip'),
    insideCompassBar: document.getElementById('insideCompassBar'),
    insideHeadingChip: document.getElementById('insideHeadingChip'),
    fsViewModeToggleBtn: document.getElementById('fsViewModeToggleBtn'),
    sphereControlHint: document.getElementById('sphereControlHint'),
    disclosureParams: document.getElementById('disclosureParams'),
    stepByStepDetails: document.getElementById('stepByStepDetails'),
    sphereFullscreenBtn: document.getElementById('sphereFullscreenBtn'),

    allSkyLayersBtn: document.getElementById('allSkyLayersBtn'),
    allSkyLayersPopover: document.getElementById('allSkyLayersPopover'),
    allSkyLayersBadge: document.getElementById('allSkyLayersBadge'),
    allSkyStageShell: document.getElementById('allSkyStageShell'),
    allSkyStage: document.getElementById('allSkyStage'),
    allSkyFullscreenBtn: document.getElementById('allSkyFullscreenBtn'),

    tabBtnGui: document.getElementById('tabBtnGui'),
    tabBtnAllSky: document.getElementById('tabBtnAllSky'),
    tabBtnAnalysis: document.getElementById('tabBtnAnalysis'),
    panelGui: document.getElementById('panelGui'),
    panelAllSky: document.getElementById('panelAllSky'),
    panelAnalysis: document.getElementById('panelAnalysis'),

    allSkyRewindBtn: document.getElementById('allSkyRewindBtn'),
    allSkyPlayBtn: document.getElementById('allSkyPlayBtn'),
    allSkyForwardBtn: document.getElementById('allSkyForwardBtn'),
    allSkyTimeRateBadge: document.getElementById('allSkyTimeRateBadge'),
    allSkyCanvas: document.getElementById('allSkyCanvas'),
    skyInspectChip: document.getElementById('skyInspectChip'),
    planetStatusGrid: document.getElementById('planetStatusGrid'),
    quickSearchWrap: document.getElementById('quickSearchWrap'),
    quickSkySearchInput: document.getElementById('quickSkySearchInput'),
    quickSkySearchClearBtn: document.getElementById('quickSkySearchClearBtn'),
    quickSkySearchDropdown: document.getElementById('quickSkySearchDropdown'),
    skyModeDarkBtn: document.getElementById('skyModeDarkBtn'),
    skyModeWhiteBtn: document.getElementById('skyModeWhiteBtn'),
    chkSkyConstLines: document.getElementById('chkSkyConstLines'),
    chkSkyConstNames: document.getElementById('chkSkyConstNames'),
    chkSkyStarNames: document.getElementById('chkSkyStarNames'),
    chkSkyGrid: document.getElementById('chkSkyGrid'),
    chkSkyMeridian: document.getElementById('chkSkyMeridian'),
    chkSkyCardinals: document.getElementById('chkSkyCardinals'),
    chkSkyEq: document.getElementById('chkSkyEq'),
    chkSkyEcl: document.getElementById('chkSkyEcl'),
    chkSkySolar: document.getElementById('chkSkySolar'),
    skyMagLimitSelect: document.getElementById('skyMagLimitSelect'),

    card1TitleText: document.getElementById('card1TitleText'),
    eqFormatSwitch: document.getElementById('eqFormatSwitch'),
    dirEqToHorizBtn: document.getElementById('dirEqToHorizBtn'),
    dirHorizToEqBtn: document.getElementById('dirHorizToEqBtn'),
    eqForwardInputs: document.getElementById('eqForwardInputs'),
    horizReverseInputs: document.getElementById('horizReverseInputs'),
    revAzInput: document.getElementById('revAzInput'),
    revAzSlider: document.getElementById('revAzSlider'),
    revAltInput: document.getElementById('revAltInput'),
    revAltSlider: document.getElementById('revAltSlider'),
    revEqResultPreview: document.getElementById('revEqResultPreview'),

    starPresetSelect: document.getElementById('starPresetSelect'),
    starMetaHint: document.getElementById('starMetaHint'),
    clearTargetBtn: document.getElementById('clearTargetBtn'),
    toggleAddStarBtn: document.getElementById('toggleAddStarBtn'),
    deleteCustomStarBtn: document.getElementById('deleteCustomStarBtn'),
    addStarPanel: document.getElementById('addStarPanel'),
    customStarName: document.getElementById('customStarName'),
    saveCustomStarBtn: document.getElementById('saveCustomStarBtn'),
    addStarError: document.getElementById('addStarError'),

    modeHmsBtn: document.getElementById('modeHmsBtn'),
    modeDecBtn: document.getElementById('modeDecBtn'),
    raHmsGroup: document.getElementById('raHmsGroup'),
    raDegGroup: document.getElementById('raDegGroup'),
    decDmsGroup: document.getElementById('decDmsGroup'),
    decDegGroup: document.getElementById('decDegGroup'),

    raH: document.getElementById('raH'),
    raM: document.getElementById('raM'),
    raS: document.getElementById('raS'),
    raDegInput: document.getElementById('raDegInput'),
    raSlider: document.getElementById('raSlider'),
    raReadoutHint: document.getElementById('raReadoutHint'),

    decSign: document.getElementById('decSign'),
    decD: document.getElementById('decD'),
    decM: document.getElementById('decM'),
    decS: document.getElementById('decS'),
    decDegInput: document.getElementById('decDegInput'),
    decSlider: document.getElementById('decSlider'),
    decReadoutHint: document.getElementById('decReadoutHint'),

    locationPresetSelect: document.getElementById('locationPresetSelect'),
    gpsBtn: document.getElementById('gpsBtn'),
    gpsStatusHint: document.getElementById('gpsStatusHint'),

    timeModeClockBtn: document.getElementById('timeModeClockBtn'),
    timeModeLstBtn: document.getElementById('timeModeLstBtn'),
    clockTimeGroup: document.getElementById('clockTimeGroup'),
    directLstGroup: document.getElementById('directLstGroup'),

    latInput: document.getElementById('latInput'),
    latSlider: document.getElementById('latSlider'),
    latHemisphere: document.getElementById('latHemisphere'),
    lonInput: document.getElementById('lonInput'),
    lonSlider: document.getElementById('lonSlider'),
    lonHemisphere: document.getElementById('lonHemisphere'),

    obsDate: document.getElementById('obsDate'),
    obsTime: document.getElementById('obsTime'),
    tzOffset: document.getElementById('tzOffset'),
    nowBtn: document.getElementById('nowBtn'),
    dayMinutesSlider: document.getElementById('dayMinutesSlider'),
    dayMinutesHint: document.getElementById('dayMinutesHint'),
    playTimeBtn: document.getElementById('playTimeBtn'),
    simSpeedSelect: document.getElementById('simSpeedSelect'),

    lstDirectDeg: document.getElementById('lstDirectDeg'),
    lstDirectSlider: document.getElementById('lstDirectSlider'),
    lstDirectHmsHint: document.getElementById('lstDirectHmsHint'),
    playLstBtn: document.getElementById('playLstBtn'),

    chkRefraction: document.getElementById('chkRefraction'),
    chkRefractionTab2: document.getElementById('chkRefractionTab2'),
    refractionQuickHint: document.getElementById('refractionQuickHint'),
    chkPrecession: document.getElementById('chkPrecession'),
    precessionQuickHint: document.getElementById('precessionQuickHint'),

    kpi1TitleLabel: document.getElementById('kpi1TitleLabel'),
    kpi1RightHint: document.getElementById('kpi1RightHint'),
    resAzDeg: document.getElementById('resAzDeg'),
    resAzDms: document.getElementById('resAzDms'),
    resCompassDir: document.getElementById('resCompassDir'),
    altKpiCard: document.getElementById('altKpiCard'),
    altCardTitleLabel: document.getElementById('altCardTitleLabel'),
    altRefractBadge: document.getElementById('altRefractBadge'),
    resAltDeg: document.getElementById('resAltDeg'),
    resAltDms: document.getElementById('resAltDms'),
    resHorizonStatus: document.getElementById('resHorizonStatus'),
    resRtsHeadline: document.getElementById('resRtsHeadline'),
    resRtsSub: document.getElementById('resRtsSub'),
    rtsMiniTag: document.getElementById('rtsMiniTag'),

    viewPresetCleanBtn: document.getElementById('viewPresetCleanBtn'),
    viewPresetTriBtn: document.getElementById('viewPresetTriBtn'),
    viewPresetSolarBtn: document.getElementById('viewPresetSolarBtn'),
    viewPresetAllBtn: document.getElementById('viewPresetAllBtn'),
    chkShowHorizArcs: document.getElementById('chkShowHorizArcs'),
    chkShowEqArcs: document.getElementById('chkShowEqArcs'),
    chkShowDiurnal: document.getElementById('chkShowDiurnal'),
    chkShowEcliptic: document.getElementById('chkShowEcliptic'),
    chkShowSphTriangle: document.getElementById('chkShowSphTriangle'),
    chkShowPlanets: document.getElementById('chkShowPlanets'),
    chkShowAllStars: document.getElementById('chkShowAllStars'),
    chkShowAnalemma: document.getElementById('chkShowAnalemma'),
    coordPosSelect: document.getElementById('coordPosSelect'),
    sphereRewindBtn: document.getElementById('sphereRewindBtn'),
    spherePlayBtn: document.getElementById('spherePlayBtn'),
    sphereForwardBtn: document.getElementById('sphereForwardBtn'),
    sphereTimeRateBadge: document.getElementById('sphereTimeRateBadge'),
    zoomInBtn: document.getElementById('zoomInBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    resetCamBtn: document.getElementById('resetCamBtn'),
    sphereStageShell: document.getElementById('sphereStageShell'),
    canvasStage: document.getElementById('canvasStage'),
    cornerCoordHud: document.getElementById('cornerCoordHud'),
    canvas: document.getElementById('celestialCanvas'),

    valSunStatus: document.getElementById('valSunStatus'),
    valSunEcl: document.getElementById('valSunEcl'),
    valSunEq: document.getElementById('valSunEq'),
    valSunHoriz: document.getElementById('valSunHoriz'),

    valMoonPhaseBadge: document.getElementById('valMoonPhaseBadge'),
    valMoonEcl: document.getElementById('valMoonEcl'),
    valMoonEq: document.getElementById('valMoonEq'),
    valMoonHoriz: document.getElementById('valMoonHoriz'),

    sphTrianglePanel: document.getElementById('sphTrianglePanel'),
    valSidePZ: document.getElementById('valSidePZ'),
    valSidePX: document.getElementById('valSidePX'),
    valSideZX: document.getElementById('valSideZX'),
    valAnglePHa: document.getElementById('valAnglePHa'),
    valAngleZQ: document.getElementById('valAngleZQ'),
    valSphLawFormula: document.getElementById('valSphLawFormula'),

    rowJd: document.getElementById('rowJd'),
    rowGmst: document.getElementById('rowGmst'),
    valJdNote: document.getElementById('valJdNote'),
    valJd: document.getElementById('valJd'),
    valGmstHms: document.getElementById('valGmstHms'),
    valGmstDeg: document.getElementById('valGmstDeg'),
    valLstHms: document.getElementById('valLstHms'),
    valLstDeg: document.getElementById('valLstDeg'),
    valHaHms: document.getElementById('valHaHms'),
    valHaDeg: document.getElementById('valHaDeg'),
    valZdDms: document.getElementById('valZdDms'),
    valZdDeg: document.getElementById('valZdDeg'),
    valRefractionArcmin: document.getElementById('valRefractionArcmin'),
    valRefractionDeg: document.getElementById('valRefractionDeg'),
    rowPrecession: document.getElementById('rowPrecession'),
    valPrecRa: document.getElementById('valPrecRa'),
    valPrecDec: document.getElementById('valPrecDec'),

    // Tab 2 Analysis Elements
    rtsTargetNameLabel: document.getElementById('rtsTargetNameLabel'),
    rtsDateTzHint: document.getElementById('rtsDateTzHint'),
    rtsRiseTime: document.getElementById('rtsRiseTime'),
    rtsRiseAz: document.getElementById('rtsRiseAz'),
    rtsTransitTime: document.getElementById('rtsTransitTime'),
    rtsTransitAlt: document.getElementById('rtsTransitAlt'),
    rtsSetTime: document.getElementById('rtsSetTime'),
    rtsSetAz: document.getElementById('rtsSetAz'),
    rtsDayLength: document.getElementById('rtsDayLength'),
    rtsCircumpolarNote: document.getElementById('rtsCircumpolarNote'),
    diurnalChartCanvas: document.getElementById('diurnalChartCanvas'),
    twilightCivil: document.getElementById('twilightCivil'),
    twilightNautical: document.getElementById('twilightNautical'),
    twilightAstro: document.getElementById('twilightAstro'),

    selectMoonTargetBtn: document.getElementById('selectMoonTargetBtn'),
    moonPhaseGroup: document.getElementById('moonPhaseGroup'),
    moonLitPath: document.getElementById('moonLitPath'),
    moonPhaseNameFull: document.getElementById('moonPhaseNameFull'),
    moonIllumPct: document.getElementById('moonIllumPct'),
    moonAgeDays: document.getElementById('moonAgeDays'),
    moonElongationInfo: document.getElementById('moonElongationInfo'),
    moonTiltInfo: document.getElementById('moonTiltInfo'),
    moonTblEcl: document.getElementById('moonTblEcl'),
    moonTblEq: document.getElementById('moonTblEq'),
    moonTblHoriz: document.getElementById('moonTblHoriz'),

    refGeomVal: document.getElementById('refGeomVal'),
    refDeltaVal: document.getElementById('refDeltaVal'),
    refAppVal: document.getElementById('refAppVal'),

    analemmaLiveBadge: document.getElementById('analemmaLiveBadge'),
    setNoonAnalemmaBtn: document.getElementById('setNoonAnalemmaBtn'),
    playAnalemmaBtn: document.getElementById('playAnalemmaBtn'),
    analemmaChartCanvas: document.getElementById('analemmaChartCanvas'),

    tabBtnLessons: document.getElementById('tabBtnLessons'),
    tabBtnPractice: document.getElementById('tabBtnPractice'),
    panelLessons: document.getElementById('panelLessons'),
    panelPractice: document.getElementById('panelPractice'),

    chkShowVisZones: document.getElementById('chkShowVisZones'),
    chkShowGalactic: document.getElementById('chkShowGalactic'),
    visZoneBadgeHint: document.getElementById('visZoneBadgeHint'),
    matEqVal: document.getElementById('matEqVal'),
    matHorizVal: document.getElementById('matHorizVal'),
    matEclVal: document.getElementById('matEclVal'),
    matGalVal: document.getElementById('matGalVal'),

    valParaDeg: document.getElementById('valParaDeg'),
    valAirmassNote: document.getElementById('valAirmassNote'),
    valAirmass: document.getElementById('valAirmass'),
    stepByStepBody: document.getElementById('stepByStepBody'),

    chkShowSepArc3D: document.getElementById('chkShowSepArc3D'),
    sepObjASelect: document.getElementById('sepObjASelect'),
    sepObjBSelect: document.getElementById('sepObjBSelect'),
    sepAngleVal: document.getElementById('sepAngleVal'),
    sepPaVal: document.getElementById('sepPaVal'),

    timeLabLonBadge: document.getElementById('timeLabLonBadge'),
    timeLabStd: document.getElementById('timeLabStd'),
    timeLabStdSub: document.getElementById('timeLabStdSub'),
    timeLabLmt: document.getElementById('timeLabLmt'),
    timeLabLmtSub: document.getElementById('timeLabLmtSub'),
    timeLabLast: document.getElementById('timeLabLast'),
    timeLabLastSub: document.getElementById('timeLabLastSub'),
    timeLabLst: document.getElementById('timeLabLst'),
    timeLabLstSub: document.getElementById('timeLabLstSub'),

    lessonNavList: document.getElementById('lessonNavList'),
    lessonContentCard: document.getElementById('lessonContentCard'),

    quizLevelSelect: document.getElementById('quizLevelSelect'),
    newCalcQuizBtn: document.getElementById('newCalcQuizBtn'),
    calcQuizPrompt: document.getElementById('calcQuizPrompt'),
    calcQuizInput: document.getElementById('calcQuizInput'),
    calcQuizUnitTag: document.getElementById('calcQuizUnitTag'),
    checkCalcQuizBtn: document.getElementById('checkCalcQuizBtn'),
    simCalcQuiz3DBtn: document.getElementById('simCalcQuiz3DBtn'),
    calcQuizFeedback: document.getElementById('calcQuizFeedback'),
    calcQuizSolutionDetails: document.getElementById('calcQuizSolutionDetails'),
    calcQuizSolTitle: document.getElementById('calcQuizSolTitle'),
    calcQuizSolMath: document.getElementById('calcQuizSolMath'),

    blindChartThemeBtn: document.getElementById('blindChartThemeBtn'),
    newBlindChartBtn: document.getElementById('newBlindChartBtn'),
    blindSkyStage: document.getElementById('blindSkyStage'),
    blindSkyCanvas: document.getElementById('blindSkyCanvas'),
    blindChartGivenHint: document.getElementById('blindChartGivenHint'),
    blindQ1Options: document.getElementById('blindQ1Options'),
    blindQ2Options: document.getElementById('blindQ2Options'),
    checkBlindChartBtn: document.getElementById('checkBlindChartBtn'),
    revealBlindLabelsBtn: document.getElementById('revealBlindLabelsBtn'),
    blindChartFeedback: document.getElementById('blindChartFeedback')
  };



  function getObjectLiveCoords(objId) {
    if (objId === 'sun') {
      return { name: 'ดวงอาทิตย์', raDeg: state.sunRaDeg, decDeg: state.sunDecDeg, vec: state.sunVec };
    }
    if (objId === 'moon') {
      return { name: 'ดวงจันทร์', raDeg: state.moonRaDeg, decDeg: state.moonDecDeg, vec: state.moonVec };
    }
    const pl = state.planets.find((p) => p.id === objId);
    if (pl) {
      return { name: pl.shortName, raDeg: pl.raDeg, decDeg: pl.decDeg, vec: pl.vec };
    }
    const st = [...BUILTIN_STARS, ...customStars].find((s) => s.id === objId);
    if (st) {
      const eq = state.usePrecession ? precessJ2000ToDate(st.raDeg, st.decDeg, state.jd) : { raDeg: st.raDeg, decDeg: st.decDeg };
      const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
      return { name: st.name.split(' (')[0], raDeg: eq.raDeg, decDeg: eq.decDeg, vec: { x: hv.x, y: hv.y, z: hv.z } };
    }
    return { name: 'เป้าหมาย', raDeg: state.effRaDeg, decDeg: state.effDecDeg, vec: state.starVec };
  }


  function getTargetDisplayName() {
    if (state.convDir === 'horiz2eq') return 'พิกัดย้อนกลับ (Az/Alt)';
    if (state.selectedStarId === 'sun') return 'ดวงอาทิตย์ (Sun)';
    if (state.selectedStarId === 'moon') return 'ดวงจันทร์ (Moon)';
    const pl = PLANET_CATALOG.find((p) => p.id === state.selectedStarId);
    if (pl) return pl.name;
    const found = [...BUILTIN_STARS, ...customStars].find((s) => s.id === state.selectedStarId);
    if (found) return found.name.split(' (')[0];
    return state.customTargetLabel || 'วัตถุท้องฟ้ากำหนดเอง';
  }


  function computeAstronomy() {
    const partsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
    const partsTime = (state.timeStr || '21:00:00').split(':').map(Number);
    const Y = partsDate[0] || 2025;
    const M = (partsDate[1] || 1) - 1;
    const D = partsDate[2] || 15;
    const hh = partsTime[0] || 0;
    const mm = partsTime[1] || 0;
    const ss = partsTime[2] || 0;

    const localMs = utcMsFromParts(Y, M, D, hh, mm, ss) + (state.subSecMs || 0);
    const utcMs = localMs - state.tzOffset * 3600 * 1000;
    const jd = utcMs / 86400000 + 2440587.5;
    state.jd = jd;

    if (state.timeMode === 'clock') {
      state.gmstDeg = gmstFromJd(jd);
      state.lstDeg = mod360(state.gmstDeg + state.lonDeg);
    } else {
      state.lstDeg = mod360(state.directLstDeg);
    }

    // Sun
    const sun = solarCoordsAtJd(jd);
    const sunHoriz = eqToHorizVector(sun.raDeg, sun.decDeg, state.lstDeg, state.latDeg);
    state.obliquityDeg = sun.epsDeg;
    state.sunLambdaDeg = sun.lambdaDeg;
    state.sunRaDeg = sun.raDeg;
    state.sunDecDeg = sun.decDeg;
    state.sunAzDeg = sunHoriz.azDeg;
    state.sunAltDeg = sunHoriz.altDeg;
    state.sunVec = { x: sunHoriz.x, y: sunHoriz.y, z: sunHoriz.z };

    // Moon
    const moon = lunarCoordsAtJd(jd, sun.lambdaDeg, sun.epsDeg);
    const moonHoriz = eqToHorizVector(moon.raDeg, moon.decDeg, state.lstDeg, state.latDeg);
    state.moonLambdaDeg = moon.lambdaDeg;
    state.moonBetaDeg = moon.betaDeg;
    state.moonRaDeg = moon.raDeg;
    state.moonDecDeg = moon.decDeg;
    state.moonAzDeg = moonHoriz.azDeg;
    state.moonAltDeg = moonHoriz.altDeg;
    state.moonVec = { x: moonHoriz.x, y: moonHoriz.y, z: moonHoriz.z };
    state.moonPhaseAngle360 = moon.phaseAngle360;
    state.moonElongDeg = moon.elongDeg;
    state.moonIllumFrac = moon.illumFrac;
    state.moonAgeDays = moon.ageDays;
    state.moonPhaseName = moon.phaseName;

    // 5 Naked-Eye Planets (Mercury, Venus, Mars, Jupiter, Saturn)
    state.planets = PLANET_CATALOG.map((p) => {
      const eq = planetEqAtJd(p, jd, sun.epsDeg);
      const hv = eqToHorizVector(eq.raDeg, eq.decDeg, state.lstDeg, state.latDeg);
      return {
        ...p,
        raDeg: eq.raDeg,
        decDeg: eq.decDeg,
        distAu: eq.distAu,
        azDeg: hv.azDeg,
        altDeg: hv.altDeg,
        vec: { x: hv.x, y: hv.y, z: hv.z }
      };
    });

    // All 13 J2000 Bright Stars (for Multi-Star 3D view & All-Sky 2D chart)
    state.allStarsPos = BUILTIN_STARS.map((st) => {
      const pCoords = state.usePrecession ? precessJ2000ToDate(st.raDeg, st.decDeg, jd) : { raDeg: st.raDeg, decDeg: st.decDeg };
      const hv = eqToHorizVector(pCoords.raDeg, pCoords.decDeg, state.lstDeg, state.latDeg);
      return {
        id: st.id,
        shortName: st.name.split(' (')[0],
        azDeg: hv.azDeg,
        altDeg: hv.altDeg,
        vec: { x: hv.x, y: hv.y, z: hv.z }
      };
    });

    if (state.convDir === 'horiz2eq') {
      // Reverse mode: Horizontal (Az, Alt) -> Equatorial (RA, Dec)
      const azIn = mod360(state.revAzDeg);
      const altIn = clamp(state.revAltDeg, -90, 90);
      const refDeg = state.useRefraction ? computeApparentRefractionDeg(altIn) : 0;
      const altGeom = clamp(altIn - refDeg, -90, 90);
      const inv = horizToEq(azIn, altGeom, state.lstDeg, state.latDeg);

      state.raDeg = inv.raDeg;
      state.decDeg = inv.decDeg;
      state.effRaDeg = inv.raDeg;
      state.effDecDeg = inv.decDeg;
      state.haDeg = inv.haDeg;
      state.azDeg = azIn;
      state.altGeomDeg = altGeom;
      state.refractionDeg = computeRefractionDeg(altGeom);
      state.altAppDeg = Math.min(90, altGeom + state.refractionDeg);
      state.altDeg = state.useRefraction ? altIn : altGeom;
      const hv = eqToHorizVector(state.effRaDeg, state.effDecDeg, state.lstDeg, state.latDeg);
      state.starVec = { x: hv.x, y: hv.y, z: hv.z };
      return;
    }

    // Forward mode: Equatorial -> Horizontal
    const selPlanet = state.planets.find((p) => p.id === state.selectedStarId);
    if (state.selectedStarId === 'sun') {
      state.raDeg = state.sunRaDeg;
      state.decDeg = state.sunDecDeg;
      state.effRaDeg = state.sunRaDeg;
      state.effDecDeg = state.sunDecDeg;
    } else if (state.selectedStarId === 'moon') {
      state.raDeg = state.moonRaDeg;
      state.decDeg = state.moonDecDeg;
      state.effRaDeg = state.moonRaDeg;
      state.effDecDeg = state.moonDecDeg;
    } else if (selPlanet) {
      state.raDeg = selPlanet.raDeg;
      state.decDeg = selPlanet.decDeg;
      state.effRaDeg = selPlanet.raDeg;
      state.effDecDeg = selPlanet.decDeg;
    } else if (state.usePrecession) {
      const prec = precessJ2000ToDate(state.raDeg, state.decDeg, jd);
      state.effRaDeg = prec.raDeg;
      state.effDecDeg = prec.decDeg;
    } else {
      state.effRaDeg = state.raDeg;
      state.effDecDeg = state.decDeg;
    }

    const res = eqToHorizVector(state.effRaDeg, state.effDecDeg, state.lstDeg, state.latDeg);
    state.haDeg = res.haDeg;
    state.altGeomDeg = res.altDeg;
    state.refractionDeg = computeRefractionDeg(res.altDeg);
    state.altAppDeg = Math.min(90, res.altDeg + state.refractionDeg);
    state.altDeg = state.useRefraction ? state.altAppDeg : state.altGeomDeg;
    state.azDeg = res.azDeg;
    state.starVec = { x: res.x, y: res.y, z: res.z };
  }

  // Compute Rise, Transit, Set & 24-Hour Altitude Curve for the current local date (cached per day/target/location)
  let rtsCacheKey = '';
  let rtsCacheVal = null;

  function computeDailyRiseTransitSet() {
    const isSun = state.convDir === 'eq2horiz' && state.selectedStarId === 'sun';
    const isMoon = state.convDir === 'eq2horiz' && state.selectedStarId === 'moon';
    const selPlanetElem = state.convDir === 'eq2horiz' ? PLANET_CATALOG.find((p) => p.id === state.selectedStarId) : null;
    const key = `${state.dateStr}|${state.latDeg.toFixed(4)}|${state.lonDeg.toFixed(4)}|${state.tzOffset}|${state.convDir}|${state.selectedStarId}|${state.useRefraction}|${state.usePrecession}|${(isSun || isMoon || selPlanetElem) ? '' : state.effRaDeg.toFixed(4) + ',' + state.effDecDeg.toFixed(4)}`;
    if (key === rtsCacheKey && rtsCacheVal) {
      return rtsCacheVal;
    }

    const partsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
    const Y = partsDate[0] || 2025;
    const M = (partsDate[1] || 1) - 1;
    const D = partsDate[2] || 15;
    const localMidnightUtcMs = utcMsFromParts(Y, M, D, 0, 0, 0) - state.tzOffset * 3600 * 1000;
    const jd0 = localMidnightUtcMs / 86400000 + 2440587.5;

    const fixedRa = state.effRaDeg;
    const fixedDec = state.effDecDeg;

    let h0 = 0;
    if (state.useRefraction) {
      if (isSun) h0 = -0.8333;
      else if (isMoon) h0 = 0.125;
      else h0 = -0.5667;
    }

    function evalAtHours(hLocal) {
      const jd = jd0 + hLocal / 24.0;
      const lst = mod360(gmstFromJd(jd) + state.lonDeg);
      let ra = fixedRa;
      let dec = fixedDec;
      if (isSun) {
        const s = solarCoordsAtJd(jd);
        ra = s.raDeg; dec = s.decDeg;
      } else if (isMoon) {
        const s = solarCoordsAtJd(jd);
        const m = lunarCoordsAtJd(jd, s.lambdaDeg, s.epsDeg);
        ra = m.raDeg; dec = m.decDeg;
      } else if (selPlanetElem) {
        const s = solarCoordsAtJd(jd);
        const pl = planetEqAtJd(selPlanetElem, jd, s.epsDeg);
        ra = pl.raDeg; dec = pl.decDeg;
      }
      const hv = eqToHorizVector(ra, dec, lst, state.latDeg);
      const ref = state.useRefraction ? computeRefractionDeg(hv.altDeg) : 0;
      return {
        hLocal,
        altGeom: hv.altDeg,
        altDisp: Math.min(90, hv.altDeg + ref),
        az: hv.azDeg
      };
    }

    const N = 144; // 10-minute intervals across 24 hours
    const samples = [];
    let riseEvent = null;
    let setEvent = null;
    let maxSample = null;
    let minGeom = 999;
    let maxGeom = -999;
    let hoursAbove = 0;

    for (let i = 0; i <= N; i++) {
      const hr = (i / N) * 24.0;
      const pt = evalAtHours(hr);
      samples.push(pt);
      if (pt.altGeom < minGeom) minGeom = pt.altGeom;
      if (pt.altGeom > maxGeom) maxGeom = pt.altGeom;
      if (!maxSample || pt.altGeom > maxSample.altGeom) {
        maxSample = pt;
      }
      if (i > 0) {
        const prev = samples[i - 1];
        const f1 = prev.altGeom - h0;
        const f2 = pt.altGeom - h0;
        if (f1 >= 0 && f2 >= 0) {
          hoursAbove += 24 / N;
        } else if (f1 < 0 && f2 >= 0 && !riseEvent) {
          // Refine Rise with bisection
          let lo = prev.hLocal, hi = pt.hLocal;
          for (let k = 0; k < 10; k++) {
            const mid = 0.5 * (lo + hi);
            if (evalAtHours(mid).altGeom - h0 >= 0) hi = mid;
            else lo = mid;
          }
          riseEvent = evalAtHours(0.5 * (lo + hi));
          hoursAbove += (pt.hLocal - riseEvent.hLocal);
        } else if (f1 >= 0 && f2 < 0 && !setEvent) {
          // Refine Set with bisection
          let lo = prev.hLocal, hi = pt.hLocal;
          for (let k = 0; k < 10; k++) {
            const mid = 0.5 * (lo + hi);
            if (evalAtHours(mid).altGeom - h0 >= 0) lo = mid;
            else hi = mid;
          }
          setEvent = evalAtHours(0.5 * (lo + hi));
          hoursAbove += (setEvent.hLocal - prev.hLocal);
        }
      }
    }

    // Refine peak transit around maxSample with golden-section search
    let a = Math.max(0, maxSample.hLocal - 0.25);
    let b = Math.min(24, maxSample.hLocal + 0.25);
    for (let k = 0; k < 12; k++) {
      const m1 = a + (b - a) / 3;
      const m2 = b - (b - a) / 3;
      if (evalAtHours(m1).altGeom < evalAtHours(m2).altGeom) a = m1;
      else b = m2;
    }
    const transitEvent = evalAtHours(0.5 * (a + b));

    let isCircumpolar = minGeom >= h0;
    let isNeverRise = maxGeom < h0;
    if (Math.abs(Math.abs(state.latDeg) - 90) < 1e-6 && !(isSun || isMoon || selPlanetElem)) {
      const poleAlt = state.latDeg >= 0 ? fixedDec : -fixedDec;
      isCircumpolar = poleAlt >= h0 - 1e-9;
      isNeverRise = poleAlt < h0 - 1e-9;
      riseEvent = null;
      setEvent = null;
      hoursAbove = isCircumpolar ? 24 : 0;
    }
    const lst0Deg = mod360(gmstFromJd(jd0) + state.lonDeg);

    rtsCacheKey = key;
    rtsCacheVal = {
      lst0Deg,
      samples,
      riseEvent,
      setEvent,
      transitEvent,
      isCircumpolar,
      isNeverRise,
      hoursAbove: isCircumpolar ? 24 : (isNeverRise ? 0 : hoursAbove)
    };
    return rtsCacheVal;
  }



  // Compute Civil (-6°), Nautical (-12°), and Astronomical (-18°) Twilight Times (cached per day/location)
  let twilightCacheKey = '';
  let twilightCacheVal = null;

  function computeDailyTwilights() {
    const key = `${state.dateStr}|${state.latDeg.toFixed(4)}|${state.lonDeg.toFixed(4)}|${state.tzOffset}`;
    if (key === twilightCacheKey && twilightCacheVal) {
      return twilightCacheVal;
    }

    const partsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
    const Y = partsDate[0] || 2025;
    const M = (partsDate[1] || 1) - 1;
    const D = partsDate[2] || 15;
    const localMidnightUtcMs = utcMsFromParts(Y, M, D, 0, 0, 0) - state.tzOffset * 3600 * 1000;
    const jd0 = localMidnightUtcMs / 86400000 + 2440587.5;

    function sunAltAtHr(hr) {
      const jd = jd0 + hr / 24.0;
      const lst = mod360(gmstFromJd(jd) + state.lonDeg);
      const s = solarCoordsAtJd(jd);
      return eqToHorizVector(s.raDeg, s.decDeg, lst, state.latDeg).altDeg;
    }

    function findCrossings(thresholdDeg) {
      let dawn = null;
      let dusk = null;
      let minA = 999;
      let prevHr = 0;
      let prevA = sunAltAtHr(0);
      minA = Math.min(minA, prevA);

      const steps = 144;
      for (let i = 1; i <= steps; i++) {
        const hr = (i / steps) * 24.0;
        const a = sunAltAtHr(hr);
        if (a < minA) minA = a;
        const f1 = prevA - thresholdDeg;
        const f2 = a - thresholdDeg;
        if (f1 < 0 && f2 >= 0 && dawn === null) {
          let lo = prevHr, hi = hr;
          for (let k = 0; k < 10; k++) {
            const mid = 0.5 * (lo + hi);
            if (sunAltAtHr(mid) >= thresholdDeg) hi = mid;
            else lo = mid;
          }
          dawn = 0.5 * (lo + hi);
        } else if (f1 >= 0 && f2 < 0 && dusk === null) {
          let lo = prevHr, hi = hr;
          for (let k = 0; k < 10; k++) {
            const mid = 0.5 * (lo + hi);
            if (sunAltAtHr(mid) >= thresholdDeg) lo = mid;
            else hi = mid;
          }
          dusk = 0.5 * (lo + hi);
        }
        prevHr = hr;
        prevA = a;
      }

      if (dawn !== null || dusk !== null) {
        const dStr = dawn !== null ? `${formatHoursToClock(dawn)} น.` : '—';
        const eStr = dusk !== null ? `${formatHoursToClock(dusk)} น.` : '—';
        return `${dStr} / ${eStr}`;
      }
      return minA >= thresholdDeg ? 'สว่างตลอดคืน (ไม่มืด)' : 'มืดตลอดวัน (ไม่สว่าง)';
    }

    twilightCacheKey = key;
    twilightCacheVal = {
      civil: findCrossings(-6),
      nautical: findCrossings(-12),
      astro: findCrossings(-18)
    };
    return twilightCacheVal;
  }



  function setHmsText(node, rawText) {
    if (!node) return;
    if (MathRender && typeof MathRender.setHmsRichText === 'function') {
      MathRender.setHmsRichText(node, rawText);
    } else {
      node.textContent = rawText;
    }
  }

  function syncEqInputsFromState(source) {
    const ra = mod360(state.raDeg);
    const dec = clamp(state.decDeg, -90, 90);

    if (source !== 'raSlider') el.raSlider.value = ra.toFixed(2);
    if (source !== 'raDegInput') el.raDegInput.value = ra.toFixed(4);
    if (source !== 'raHms') {
      const hms = degToHmsParts(ra);
      el.raH.value = hms.h;
      el.raM.value = hms.m;
      el.raS.value = Number(hms.s.toFixed(1));
    }

    if (source !== 'decSlider') el.decSlider.value = dec.toFixed(2);
    if (source !== 'decDegInput') el.decDegInput.value = dec.toFixed(4);
    if (source !== 'decDms') {
      const dms = degToDmsParts(dec);
      el.decSign.value = String(dms.sign);
      el.decD.value = dms.d;
      el.decM.value = dms.m;
      el.decS.value = Number(dms.s.toFixed(1));
    }

    setHmsText(el.raReadoutHint, `${formatHms(ra)} (${ra.toFixed(2)}°)`);
    el.decReadoutHint.textContent = `${formatSignedDms(dec)} (${dec >= 0 ? '+' : ''}${dec.toFixed(2)}°)`;
  }

  function renderMoonPhaseSvg() {
    const svgRotDeg = computeMoonLitAngleDeg(state.moonVec, state.sunVec);

    el.moonPhaseGroup.setAttribute('transform', `rotate(${svgRotDeg.toFixed(1)})`);
    el.moonTiltInfo.textContent = `มุมเอียงเสี้ยวเทียบจุดเหนือศีรษะ (↑ Z): ${svgRotDeg >= 0 ? '+' : ''}${svgRotDeg.toFixed(1)}°`;

    const R = 40;
    const cosPsi = Math.cos(state.moonElongDeg * DEG2RAD);
    const rx = Math.abs(cosPsi) * R;

    if (state.moonIllumFrac < 0.008) {
      el.moonLitPath.setAttribute('d', '');
      return;
    }
    if (state.moonIllumFrac > 0.992) {
      el.moonLitPath.setAttribute('d', `M 0 ${-R} A ${R} ${R} 0 1 1 0 ${R} A ${R} ${R} 0 1 1 0 ${-R} Z`);
      return;
    }

    const isGibbous = state.moonElongDeg >= 90;
    const termSweep = isGibbous ? 1 : 0;
    const dPath = `M 0 ${-R} A ${R} ${R} 0 0 1 0 ${R} A ${rx.toFixed(2)} ${R} 0 0 ${termSweep} 0 ${-R} Z`;
    el.moonLitPath.setAttribute('d', dPath);
  }

  let lastSphLawLatexMs = 0;
  let lastStepLatexMs = 0;
  let lastDomHudTs = 0;
  let stepBlockNodes = null;

  function isDetailsPopoverOpen() {
    if (!el.sphDetailsPopover) return false;
    try {
      return el.sphDetailsPopover.matches(':popover-open');
    } catch (_e) {
      return false;
    }
  }

  function ensureStepBlockNodes() {
    if (stepBlockNodes) return stepBlockNodes;
    el.stepByStepBody.replaceChildren();
    stepBlockNodes = [];
    for (let i = 0; i < 4; i += 1) {
      const blk = document.createElement('div');
      blk.className = 'step-block';
      const tl = document.createElement('div');
      tl.className = 'step-block-title';
      const mt = document.createElement('div');
      mt.className = 'step-block-math';
      blk.append(tl, mt);
      el.stepByStepBody.appendChild(blk);
      stepBlockNodes.push({ blk, tl, mt });
    }
    return stepBlockNodes;
  }

  if (el.sphDetailsPopover) {
    el.sphDetailsPopover.addEventListener('toggle', (e) => {
      if (e.newState === 'open') {
        lastDomHudTs = 0;
        lastStepLatexMs = 0;
        renderOutputs();
      }
    });
  }
  if (el.disclosureParams) {
    el.disclosureParams.addEventListener('toggle', () => {
      if (el.disclosureParams.open) {
        lastDomHudTs = 0;
        lastStepLatexMs = 0;
        renderOutputs();
      }
    });
  }
  if (el.stepByStepDetails) {
    el.stepByStepDetails.addEventListener('toggle', () => {
      if (el.stepByStepDetails.open) {
        lastDomHudTs = 0;
        lastStepLatexMs = 0;
        renderOutputs();
      }
    });
  }

  function renderOutputs() {
    computeAstronomy();

    const nowPerfRts = performance.now();
    const detailsPopOpen = isDetailsPopoverOpen();
    const shouldUpdateHud = !state.isPlaying || lastDomHudTs === 0 || (nowPerfRts - lastDomHudTs >= 80);

    // Daily Rise / Transit / Set Calculation (throttled during sidereal_day rapid playback)
    if (!lastRtsResult || (shouldUpdateHud && (!state.isPlaying || state.simSpeed !== 'sidereal_day' || state.activeTab === 'analysis' || detailsPopOpen || (nowPerfRts - lastRtsCalcTs) > 250))) {
      lastRtsResult = computeDailyRiseTransitSet();
      lastRtsCalcTs = nowPerfRts;
    }
    const rts = lastRtsResult;

    if (shouldUpdateHud) {
      lastDomHudTs = nowPerfRts;

      const isPlanetSel = PLANET_CATALOG.some((p) => p.id === state.selectedStarId);
      if (state.convDir === 'eq2horiz' && (state.selectedStarId === 'sun' || state.selectedStarId === 'moon' || isPlanetSel)) {
        syncEqInputsFromState('solarLunarAuto');
      }

      el.latHemisphere.textContent = state.latDeg >= 0 ? 'ซีกโลกเหนือ (N)' : 'ซีกโลกใต้ (S)';
      el.lonHemisphere.textContent = state.lonDeg >= 0 ? 'ตะวันออก (E)' : 'ตะวันตก (W)';

      const refArcmin = state.refractionDeg * 60;
      if (state.useRefraction) {
        el.refractionQuickHint.textContent = `กำลังใช้งาน (+${refArcmin.toFixed(1)} ลิปดา)`;
      } else {
        el.refractionQuickHint.textContent = 'ไม่ได้ใช้งาน (แสดงมุมเงยเรขาคณิต)';
      }

      // Primary KPIs (adapt cleanly for Forward Eq->Horiz vs Reverse Horiz->Eq)
      if (state.convDir === 'horiz2eq') {
        el.kpi1TitleLabel.textContent = 'ไรต์แอสเซนชัน (RA, α)';
        el.kpi1RightHint.textContent = 'คำนวณย้อนกลับจาก Az, Alt';
        setHmsText(el.resAzDeg, formatHms(state.effRaDeg));
        el.resAzDms.textContent = `${state.effRaDeg.toFixed(3)}°`;
        el.resCompassDir.textContent = `Az ${state.azDeg.toFixed(1)}° (${compassShort(state.azDeg)})`;

        el.altCardTitleLabel.textContent = 'เดคลิเนชัน (Dec, δ)';
        el.altRefractBadge.textContent = `Alt ${state.altDeg >= 0 ? '+' : ''}${state.altDeg.toFixed(1)}°`;
        el.resAltDeg.textContent = `${state.effDecDeg >= 0 ? '+' : ''}${state.effDecDeg.toFixed(2)}°`;
        el.resAltDms.textContent = formatSignedDms(state.effDecDeg);
        setHmsText(el.revEqResultPreview, `→ α: ${formatHms(state.effRaDeg)} • δ: ${formatSignedDms(state.effDecDeg)}`);
      } else {
        el.kpi1TitleLabel.textContent = 'มุมทิศ (Azimuth, Az)';
        el.kpi1RightHint.textContent = 'N=0° E=90° S=180° W=270°';
        if (el.resAzDeg.dataset) el.resAzDeg.dataset.lastHmsRaw = '';
        el.resAzDeg.textContent = `${state.azDeg.toFixed(2)}°`;
        el.resAzDms.textContent = formatAzDms(state.azDeg);
        el.resCompassDir.textContent = compassLabel(state.azDeg);

        if (state.useRefraction) {
          el.altCardTitleLabel.textContent = 'มุมเงยปรากฏ (แก้หักเหแล้ว)';
          el.altRefractBadge.textContent = `ΔR +${refArcmin.toFixed(1)}' (Alt₀ ${state.altGeomDeg >= 0 ? '+' : ''}${state.altGeomDeg.toFixed(2)}°)`;
        } else {
          el.altCardTitleLabel.textContent = 'มุมเงยเรขาคณิต (Altitude)';
          el.altRefractBadge.textContent = `ไม่รวม ΔR (${refArcmin.toFixed(1)}')`;
        }

        const altSign = state.altDeg >= 0 ? '+' : '';
        el.resAltDeg.textContent = `${altSign}${state.altDeg.toFixed(2)}°`;
        el.resAltDms.textContent = formatSignedDms(state.altDeg);
      }

      if (state.altDeg >= 0) {
        el.altKpiCard.classList.remove('below-horizon');
        el.resHorizonStatus.className = 'status-pill up';
        el.resHorizonStatus.textContent = 'อยู่เหนือขอบฟ้า (มองเห็นได้)';
      } else {
        el.altKpiCard.classList.add('below-horizon');
        el.resHorizonStatus.className = 'status-pill down';
        el.resHorizonStatus.textContent = 'อยู่ใต้ขอบฟ้า (ลับขอบฟ้า)';
      }

      const riseTxt = rts.riseEvent ? formatHoursToClock(rts.riseEvent.hLocal) : '—';
      const transTxt = formatHoursToClock(rts.transitEvent.hLocal);
      const setTxt = rts.setEvent ? formatHoursToClock(rts.setEvent.hLocal) : '—';

      if (rts.isCircumpolar) {
        el.resRtsHeadline.textContent = `ค้างฟ้าตลอด 24 ชม.`;
        el.resRtsSub.textContent = `สูงสุด ${transTxt} น. (${rts.transitEvent.altDisp >= 0 ? '+' : ''}${rts.transitEvent.altDisp.toFixed(1)}°)`;
      } else if (rts.isNeverRise) {
        el.resRtsHeadline.textContent = `ไม่ขึ้นพ้นขอบฟ้า`;
        el.resRtsSub.textContent = `อยู่ใต้ขอบฟ้าตลอดทั้งวัน ณ ละติจูดนี้`;
      } else {
        el.resRtsHeadline.textContent = `↑ ${riseTxt} • ★ ${transTxt} • ↓ ${setTxt}`;
        const rAzTxt = rts.riseEvent ? `Azขึ้น ${rts.riseEvent.az.toFixed(0)}°` : '';
        const sAzTxt = rts.setEvent ? `Azตก ${rts.setEvent.az.toFixed(0)}°` : '';
        el.resRtsSub.textContent = `${rAzTxt}${rAzTxt && sAzTxt ? ' • ' : ''}${sAzTxt}`;
      }

      // Breakdown table
      if (state.timeMode === 'clock') {
        el.rowJd.classList.remove('hidden');
        el.rowGmst.classList.remove('hidden');
        const signTz = state.tzOffset >= 0 ? '+' : '';
        el.valJdNote.textContent = `UTC${signTz}${state.tzOffset}`;
        el.valJd.textContent = state.jd.toFixed(5);
        setHmsText(el.valGmstHms, formatHms(state.gmstDeg));
        el.valGmstDeg.textContent = `${state.gmstDeg.toFixed(4)}°`;
      } else {
        el.rowJd.classList.add('hidden');
        el.rowGmst.classList.add('hidden');
      }

      setHmsText(el.valLstHms, formatHms(state.lstDeg));
      el.valLstDeg.textContent = `${state.lstDeg.toFixed(4)}°`;
      setHmsText(el.valHaHms, formatHms(state.haDeg));
      el.valHaDeg.textContent = `${state.haDeg.toFixed(4)}°`;

      const zd = 90 - state.altGeomDeg;
      el.valZdDms.textContent = formatSignedDms(zd).replace(/^\+/, '');
      el.valZdDeg.textContent = `${zd.toFixed(4)}°`;
      el.valRefractionArcmin.textContent = `+${refArcmin.toFixed(2)}'`;
      el.valRefractionDeg.textContent = `+${state.refractionDeg.toFixed(4)}°`;

      const isSolarLunar = state.convDir === 'horiz2eq' || state.selectedStarId === 'sun' || state.selectedStarId === 'moon' || isPlanetSel;
      const obsYear = (state.dateStr || '2025-01-15').slice(0, 4);
      if (isSolarLunar) {
        el.precessionQuickHint.textContent = 'วัตถุระบบสุริยะ/โหมดย้อนกลับใช้ยุคปัจจุบัน';
        el.rowPrecession.classList.add('hidden');
      } else if (state.usePrecession) {
        el.precessionQuickHint.textContent = `กำลังใช้งาน (J2000 → ยุคปี ${obsYear})`;
        el.rowPrecession.classList.remove('hidden');
        setHmsText(el.valPrecRa, formatHms(state.effRaDeg));
        el.valPrecDec.textContent = formatSignedDms(state.effDecDeg);
      } else {
        el.precessionQuickHint.textContent = 'ไม่ได้ใช้งาน (ใช้พิกัด J2000 โดยตรง)';
        el.rowPrecession.classList.add('hidden');
      }

      setHmsText(el.lstDirectHmsHint, formatHms(state.directLstDeg));

      // Sun & Moon strips
      el.valSunStatus.textContent = state.sunAltDeg >= -0.833 ? 'กลางวัน / เหนือขอบฟ้า' : 'กลางคืน / ใต้ขอบฟ้า';
      el.valSunEcl.textContent = `λ ${state.sunLambdaDeg.toFixed(2)}° • β 0.00°`;
      const sunHms = degToHmsParts(state.sunRaDeg);
      setHmsText(el.valSunEq, `${pad2(sunHms.h)}h ${pad2(sunHms.m)}m • ${state.sunDecDeg >= 0 ? '+' : ''}${state.sunDecDeg.toFixed(2)}°`);
      el.valSunHoriz.textContent = `Az ${state.sunAzDeg.toFixed(1)}° • Alt ${state.sunAltDeg >= 0 ? '+' : ''}${state.sunAltDeg.toFixed(1)}°`;

      el.valMoonPhaseBadge.textContent = `${state.moonPhaseName.split(' (')[0]} • ${(state.moonIllumFrac * 100).toFixed(0)}%`;
      el.valMoonEcl.textContent = `λ ${state.moonLambdaDeg.toFixed(1)}° • β ${state.moonBetaDeg >= 0 ? '+' : ''}${state.moonBetaDeg.toFixed(1)}°`;
      const moonHms = degToHmsParts(state.moonRaDeg);
      setHmsText(el.valMoonEq, `${pad2(moonHms.h)}h ${pad2(moonHms.m)}m • ${state.moonDecDeg >= 0 ? '+' : ''}${state.moonDecDeg.toFixed(1)}°`);
      el.valMoonHoriz.textContent = `Az ${state.moonAzDeg.toFixed(1)}° • Alt ${state.moonAltDeg >= 0 ? '+' : ''}${state.moonAltDeg.toFixed(1)}°`;

      // Dynamic Spherical Triangle (P-Z-X) — sync SCP when latDeg < 0
      const isSouthHem = state.latDeg < 0;
      const sidePZ = isSouthHem ? (90 - Math.abs(state.latDeg)) : (90 - state.latDeg);
      const sidePX = isSouthHem ? (90 + state.effDecDeg) : (90 - state.effDecDeg);
      const sideZX = 90 - state.altGeomDeg;
      const angleP = state.haDeg <= 180 ? state.haDeg : 360 - state.haDeg;
      const angleZ = state.azDeg <= 180 ? state.azDeg : 360 - state.azDeg;

      const latR = state.latDeg * DEG2RAD;
      const decR = state.effDecDeg * DEG2RAD;
      const altR = state.altGeomDeg * DEG2RAD;
      const denomQ = Math.cos(decR) * Math.cos(altR);
      let angleQ = 0;
      if (Math.abs(denomQ) > 1e-6) {
        const cosQ = (Math.sin(latR) - Math.sin(decR) * Math.sin(altR)) / denomQ;
        angleQ = Math.acos(clamp(cosQ, -1, 1)) * RAD2DEG;
      }

      el.sphTrianglePanel.classList.toggle('hidden', !state.showSphTriangle);
      el.valSidePZ.textContent = `${sidePZ.toFixed(2)}°`;
      el.valSidePX.textContent = `${sidePX.toFixed(2)}°`;
      el.valSideZX.textContent = `${sideZX.toFixed(2)}°`;
      const haHms = degToHmsParts(state.haDeg);
      setHmsText(el.valAnglePHa, `${pad2(haHms.h)}h ${pad2(haHms.m)}m (${state.haDeg.toFixed(1)}°) • ∠P ${angleP.toFixed(1)}°`);
      el.valAngleZQ.textContent = `∠Z ${angleZ.toFixed(1)}° • q ${angleQ.toFixed(1)}°`;
      if (state.showSphTriangle && (!state.isPlaying || el.valSphLawFormula.dataset.katexDone !== '1' || (nowPerfRts - lastSphLawLatexMs >= 160))) {
        lastSphLawLatexMs = nowPerfRts;
        const sphLawFallback = `cos(${sideZX.toFixed(1)}°) = cos(${sidePZ.toFixed(1)}°)·cos(${sidePX.toFixed(1)}°) + sin(${sidePZ.toFixed(1)}°)·sin(${sidePX.toFixed(1)}°)·cos(${state.haDeg.toFixed(1)}°)`;
        if (MathRender) {
          const sphLawTex = `\\cos(${sideZX.toFixed(1)}^\\circ) = \\cos(${sidePZ.toFixed(1)}^\\circ)\\cos(${sidePX.toFixed(1)}^\\circ) + \\sin(${sidePZ.toFixed(1)}^\\circ)\\sin(${sidePX.toFixed(1)}^\\circ)\\cos(${state.haDeg.toFixed(1)}^\\circ)`;
          MathRender.renderTex(el.valSphLawFormula, sphLawTex, { displayMode: false, fallbackText: sphLawFallback });
        } else {
          el.valSphLawFormula.textContent = sphLawFallback;
        }
      }

      // Tab 3 Detailed Updates (gated strictly on analysis tab or open Details popover)
      if (state.activeTab === 'analysis' || detailsPopOpen) {
        el.rtsTargetNameLabel.textContent = getTargetDisplayName();
        const signTz = state.tzOffset >= 0 ? '+' : '';
        el.rtsDateTzHint.textContent = `วันที่ ${state.dateStr} (UTC${signTz}${state.tzOffset})`;
        el.rtsRiseTime.textContent = rts.isCircumpolar ? 'ค้างฟ้า' : (rts.isNeverRise ? 'ไม่ขึ้น' : `${riseTxt} น.`);
        el.rtsRiseAz.textContent = rts.riseEvent ? `มุมทิศขึ้น: ${rts.riseEvent.az.toFixed(1)}° (${compassShort(rts.riseEvent.az)})` : 'ไม่มีจุดตัดขอบฟ้าขาขึ้น';
        el.rtsTransitTime.textContent = `${transTxt} น.`;
        el.rtsTransitAlt.textContent = `มุมเงยสูงสุด: ${rts.transitEvent.altDisp >= 0 ? '+' : ''}${rts.transitEvent.altDisp.toFixed(2)}°`;
        el.rtsSetTime.textContent = rts.isCircumpolar ? 'ค้างฟ้า' : (rts.isNeverRise ? 'ไม่ขึ้น' : `${setTxt} น.`);
        el.rtsSetAz.textContent = rts.setEvent ? `มุมทิศตก: ${rts.setEvent.az.toFixed(1)}° (${compassShort(rts.setEvent.az)})` : 'ไม่มีจุดตัดขอบฟ้าขาตก';
        el.rtsDayLength.textContent = `เหนือขอบฟ้า ${rts.hoursAbove.toFixed(1)} ชม.`;
        el.rtsCircumpolarNote.textContent = rts.isCircumpolar
          ? 'ดาวค้างฟ้า (Circumpolar) มองเห็นได้ตลอดคืน'
          : (rts.isNeverRise ? 'อยู่ใต้ขอบฟ้าตลอด 24 ชม.' : 'ขึ้นทางทิศตะวันออกและตกทางทิศตะวันตก');

        const tw = computeDailyTwilights();
        el.twilightCivil.textContent = tw.civil;
        el.twilightNautical.textContent = tw.nautical;
        el.twilightAstro.textContent = tw.astro;

        renderMoonPhaseSvg();
        el.moonPhaseNameFull.textContent = state.moonPhaseName;
        el.moonIllumPct.textContent = `${(state.moonIllumFrac * 100).toFixed(1)}%`;
        el.moonAgeDays.textContent = state.moonAgeDays.toFixed(1);
        el.moonElongationInfo.textContent = `มุมห่างจากดวงอาทิตย์ (Elongation): ${state.moonElongDeg.toFixed(1)}°`;
        el.moonTblEcl.textContent = `λ ${state.moonLambdaDeg.toFixed(2)}° , β ${state.moonBetaDeg >= 0 ? '+' : ''}${state.moonBetaDeg.toFixed(2)}°`;
        setHmsText(el.moonTblEq, `${formatHms(state.moonRaDeg)} , ${formatSignedDms(state.moonDecDeg)}`);
        el.moonTblHoriz.textContent = `Az ${state.moonAzDeg.toFixed(2)}° , Alt ${state.moonAltDeg >= 0 ? '+' : ''}${state.moonAltDeg.toFixed(2)}°`;

        el.refGeomVal.textContent = `${state.altGeomDeg >= 0 ? '+' : ''}${state.altGeomDeg.toFixed(3)}°`;
        el.refDeltaVal.textContent = `+${refArcmin.toFixed(2)}' (+${state.refractionDeg.toFixed(3)}°)`;
        el.refAppVal.textContent = `${state.altAppDeg >= 0 ? '+' : ''}${state.altAppDeg.toFixed(3)}°`;
      }

      // 4 Celestial Coordinate Systems + Visibility Zone Classification
      const eclTarget = eqToEcliptic(state.effRaDeg, state.effDecDeg, state.obliquityDeg);
      const galEqJ2000 = isSolarLunar
        ? precessDateToJ2000(state.effRaDeg, state.effDecDeg, state.jd)
        : { raDeg: state.raDeg, decDeg: state.decDeg };
      const galTarget = eqToGalacticJ2000(galEqJ2000.raDeg, galEqJ2000.decDeg);
      setHmsText(el.matEqVal, `α ${formatHms(state.effRaDeg)}  •  δ ${state.effDecDeg >= 0 ? '+' : ''}${state.effDecDeg.toFixed(2)}°`);
      el.matHorizVal.textContent = `Az ${state.azDeg.toFixed(2)}°  •  Alt ${state.altDeg >= 0 ? '+' : ''}${state.altDeg.toFixed(2)}°`;
      el.matEclVal.textContent = `λ ${eclTarget.lambdaDeg.toFixed(2)}°  •  β ${eclTarget.betaDeg >= 0 ? '+' : ''}${eclTarget.betaDeg.toFixed(2)}°`;
      el.matGalVal.textContent = `l ${galTarget.lDeg.toFixed(2)}°  •  b ${galTarget.bDeg >= 0 ? '+' : ''}${galTarget.bDeg.toFixed(2)}°`;

      const circLim = 90 - Math.abs(state.latDeg);
      if (Math.abs(state.latDeg) < 1e-4) {
        if (Math.abs(state.effDecDeg) >= 89.999) {
          el.visZoneBadgeHint.textContent = 'โซนการมองเห็น: แนบขอบฟ้าตลอดเวลา (ผู้สังเกตอยู่ที่เส้นศูนย์สูตร)';
        } else {
          el.visZoneBadgeHint.textContent = 'โซนการมองเห็น: ขึ้น-ตกปกติ (ผู้สังเกตอยู่ที่เส้นศูนย์สูตร)';
        }
      } else if (rts.isCircumpolar) {
        const hemiTxt = state.latDeg >= 0 ? 'ซีกเหนือ' : 'ซีกใต้';
        el.visZoneBadgeHint.textContent = `โซนการมองเห็น: ดาวค้างฟ้า${hemiTxt} (ขอบเรขาคณิต |δ| ≥ ${circLim.toFixed(1)}°)`;
      } else if (rts.isNeverRise) {
        const signLim = state.latDeg >= 0 ? `−${circLim.toFixed(1)}°` : `+${circLim.toFixed(1)}°`;
        el.visZoneBadgeHint.textContent = `โซนการมองเห็น: ไม่ขึ้นพ้นขอบฟ้า (ขอบเรขาคณิต δ ${state.latDeg >= 0 ? '≤' : '≥'} ${signLim})`;
      } else {
        el.visZoneBadgeHint.textContent = `โซนการมองเห็น: ขึ้น-ตกปกติ (−${circLim.toFixed(1)}° < δ < +${circLim.toFixed(1)}°)`;
      }

      // Parallactic Angle q & Relative Airmass X
      const qSigned = computeParallacticSigned(state.haDeg, state.effDecDeg, state.latDeg);
      el.valParaDeg.textContent = `${qSigned >= 0 ? '+' : ''}${qSigned.toFixed(2)}°`;

      const airmass = computeAirmass(state.altAppDeg);
      if (airmass !== null) {
        el.valAirmass.textContent = airmass.toFixed(3);
        el.valAirmassNote.textContent = airmass < 1.5 ? 'ทัศนวิสัยดี (ใกล้จุดเหนือศีรษะ)' : (airmass < 2.5 ? 'มวลอากาศปานกลาง' : 'ใกล้ขอบฟ้า (ลดทอนแสงสูง)');
      } else {
        el.valAirmass.textContent = '—';
        el.valAirmassNote.textContent = 'วัตถุอยู่ใต้ขอบฟ้า';
      }

      // Live Step-by-Step Spherical Trigonometry Derivation (gated strictly on stepsOpen even when paused)
      const stepsOpen = Boolean(detailsPopOpen && el.disclosureParams && el.disclosureParams.open && el.stepByStepDetails && el.stepByStepDetails.open);
      if (stepsOpen && (!state.isPlaying || lastStepLatexMs === 0 || (nowPerfRts - lastStepLatexMs >= 180))) {
        lastStepLatexMs = nowPerfRts;
        const sinAlt0 = Math.sin(decR) * Math.sin(latR) + Math.cos(decR) * Math.cos(latR) * Math.cos(state.haDeg * DEG2RAD);
        const yAz = -Math.cos(decR) * Math.sin(state.haDeg * DEG2RAD);
        const xAz = Math.sin(decR) * Math.cos(latR) - Math.cos(decR) * Math.sin(latR) * Math.cos(state.haDeg * DEG2RAD);
        const airmassTxt = airmass !== null ? airmass.toFixed(3) : 'ใต้ขอบฟ้า';
        const airmassTex = airmass !== null ? airmass.toFixed(3) : '\\text{ใต้ขอบฟ้า}';
        const decStr = state.effDecDeg.toFixed(2);
        const latStr = state.latDeg.toFixed(2);
        const haStr2 = state.haDeg.toFixed(2);
        const altGeomSigned = `${state.altGeomDeg >= 0 ? '+' : ''}${state.altGeomDeg.toFixed(3)}`;
        const altAppSigned = `${state.altAppDeg >= 0 ? '+' : ''}${state.altAppDeg.toFixed(3)}`;
        const stepsData = [
          {
            t: 'ขั้นที่ 1: คำนวณมุมชั่วโมง (Hour Angle, H)',
            m: `H = (LST − α) mod 360° = (${state.lstDeg.toFixed(3)}° − ${state.effRaDeg.toFixed(3)}°) mod 360° = ${state.haDeg.toFixed(4)}° (${formatHms(state.haDeg)})`,
            tex: `\\begin{aligned} H &= (\\mathrm{LST} - \\alpha) \\bmod 360^\\circ = (${state.lstDeg.toFixed(3)}^\\circ - ${state.effRaDeg.toFixed(3)}^\\circ) \\bmod 360^\\circ \\\\ &= ${state.haDeg.toFixed(4)}^\\circ \\; (${formatHmsTex(state.haDeg)}) \\end{aligned}`
          },
          {
            t: 'ขั้นที่ 2: กฎโคไซน์ทรงกลมหาค่ามุมเงยเรขาคณิต (Alt₀) และระยะจุดเหนือศีรษะ (z₀)',
            m: `sin(Alt₀) = sin(${decStr}°)·sin(${latStr}°) + cos(${decStr}°)·cos(${latStr}°)·cos(${haStr2}°)\nsin(Alt₀) = ${sinAlt0.toFixed(5)}  →  Alt₀ = ${altGeomSigned}°  (z₀ = 90° − Alt₀ = ${zd.toFixed(3)}°)`,
            tex: `\\begin{aligned} \\sin(\\mathrm{Alt}_0) &= \\sin(${decStr}^\\circ)\\sin(${latStr}^\\circ) + \\cos(${decStr}^\\circ)\\cos(${latStr}^\\circ)\\cos(${haStr2}^\\circ) \\\\ &= ${sinAlt0.toFixed(5)} \\\\ \\mathrm{Alt}_0 &= ${altGeomSigned}^\\circ, \\qquad z_0 = 90^\\circ - \\mathrm{Alt}_0 = ${zd.toFixed(3)}^\\circ \\end{aligned}`
          },
          {
            t: 'ขั้นที่ 3: หามุมทิศ (Azimuth) ด้วย atan2 เพื่อระบุจตุภาคที่ถูกต้อง',
            m: `แกนตะวันออก Y = −cos(δ)·sin(H) = ${yAz.toFixed(5)} , แกนเหนือ X = sin(δ)·cos(φ) − cos(δ)·sin(φ)·cos(H) = ${xAz.toFixed(5)}\nAz = atan2(Y, X) mod 360° = ${state.azDeg.toFixed(3)}° (${compassLabel(state.azDeg)})`,
            tex: `\\begin{aligned} Y &= -\\cos\\delta\\sin H = ${yAz.toFixed(5)} \\\\ X &= \\sin\\delta\\cos\\varphi - \\cos\\delta\\sin\\varphi\\cos H = ${xAz.toFixed(5)} \\\\ \\mathrm{Az} &= \\operatorname{atan2}(Y, X) \\bmod 360^\\circ = ${state.azDeg.toFixed(3)}^\\circ \\; (\\text{${compassLabel(state.azDeg)}}) \\end{aligned}`
          },
          {
            t: 'ขั้นที่ 4: แก้การหักเหแสงบรรยากาศ (ΔR) และมวลอากาศ (Airmass X, Kasten–Young 1989)',
            m: state.altGeomDeg < -1.0
              ? `ต่ำกว่าขอบฟ้า (< −1°): ΔR = 0  →  Alt(ปรากฏ) = ${altAppSigned}°  •  Airmass X = ${airmassTxt}`
              : `ΔR = +${refArcmin.toFixed(2)}' (+${state.refractionDeg.toFixed(4)}°)  →  Alt(ปรากฏ) = ${altAppSigned}°  •  Airmass X = ${airmassTxt} (X ≈ sec z เมื่อ z ≲ 70°)`,
            tex: state.altGeomDeg < -1.0
              ? `\\mathrm{Alt}_0 < -1^\\circ \\implies \\Delta R = 0, \\quad \\mathrm{Alt}_{\\text{ปรากฏ}} = ${altAppSigned}^\\circ, \\quad X_{\\text{airmass}} = ${airmassTex}`
              : `\\Delta R = +${refArcmin.toFixed(2)}'\\;(+${state.refractionDeg.toFixed(4)}^\\circ) \\implies \\mathrm{Alt}_{\\text{ปรากฏ}} = ${altAppSigned}^\\circ, \\quad X_{\\text{airmass}} = ${airmassTex}`
          }
        ];
        const nodes = ensureStepBlockNodes();
        stepsData.forEach((st, idx) => {
          const node = nodes[idx];
          node.tl.textContent = st.t;
          if (MathRender) {
            MathRender.renderTex(node.mt, st.tex, { displayMode: true, fallbackText: st.m });
          } else {
            node.mt.textContent = st.m;
          }
        });
      }

      // Angular Separation Calculator
      if (el.sepObjASelect.options.length > 0) {
        const objA = getObjectLiveCoords(state.sepObjA);
        const objB = getObjectLiveCoords(state.sepObjB);
        const sep = computeAngularSeparation(objA.raDeg, objA.decDeg, objB.raDeg, objB.decDeg);
        el.sepAngleVal.textContent = `${sep.sepDeg.toFixed(3)}° (${formatSignedDms(sep.sepDeg).replace(/^\+/, '')})`;
        el.sepPaVal.textContent = `${sep.paDeg.toFixed(2)}° (${compassShort(sep.paDeg)})`;
      }

      // Astronomical Time Scales Lab
      if (!state.isPlaying || state.activeTab === 'analysis') {
        const stdMeridian = state.tzOffset * 15;
        const dLonMin = (state.lonDeg - stdMeridian) * 4;
        const sunNow = solarCoordsAtJd(state.jd);
        let eotDiff = sunNow.meanLon - sunNow.raDeg;
        if (eotDiff > 180) eotDiff -= 360;
        if (eotDiff < -180) eotDiff += 360;
        const eotMin = eotDiff * 4;

        const tParts = (state.timeStr || '21:00:00').split(':').map(Number);
        const stdTotalSec = ((tParts[0] || 0) * 3600) + ((tParts[1] || 0) * 60) + (tParts[2] || 0);
        const fmtSecClock = (totSec) => {
          const w = ((Math.round(totSec) % 86400) + 86400) % 86400;
          const hh = Math.floor(w / 3600);
          const mm = Math.floor((w % 3600) / 60);
          const ss = w % 60;
          return `${pad2(hh)}:${pad2(mm)}:${pad2(ss)}`;
        };
        const lmtSec = stdTotalSec + dLonMin * 60;
        const lastSec = lmtSec + eotMin * 60;

        el.timeLabLonBadge.textContent = `เมอริเดียนเขตเวลา: ${stdMeridian >= 0 ? '+' : ''}${stdMeridian.toFixed(1)}° • ผู้สังเกต: ${state.lonDeg.toFixed(2)}°`;
        el.timeLabStd.textContent = fmtSecClock(stdTotalSec);
        el.timeLabStdSub.textContent = `UTC${state.tzOffset >= 0 ? '+' : ''}${state.tzOffset}`;
        el.timeLabLmt.textContent = fmtSecClock(lmtSec);
        el.timeLabLmtSub.textContent = `แก้ลองจิจูด ${dLonMin >= 0 ? '+' : ''}${dLonMin.toFixed(1)} นาที`;
        el.timeLabLast.textContent = fmtSecClock(lastSec);
        el.timeLabLastSub.textContent = `สมการเวลา EoT ${eotMin >= 0 ? '+' : ''}${eotMin.toFixed(1)} นาที`;
        setHmsText(el.timeLabLst, formatHms(state.lstDeg));
        el.timeLabLstSub.textContent = `${state.lstDeg.toFixed(2)}° (ดาว α=LST อยู่บนเมอริเดียน)`;
      }

      updateCornerCoordHud();
      if (el.clearTargetBtn) {
        el.clearTargetBtn.classList.toggle('hidden', state.targetHidden);
      }
      syncTargetToggleUI();
      syncSkyInspectChipLive();
      syncImmersiveHudPills();
    }

    if (state.activeTab === 'gui') {
      drawCelestialSphere();
    } else if (state.activeTab === 'allsky') {
      if (state.allSkySubMode === 'polarishunt') {
        renderPolarisHuntView();
      } else {
        drawAllSkyChart();
      }
      const planetsPopOpen = Boolean(document.getElementById('allSkyPlanetsPopover')?.matches?.(':popover-open'));
      if (planetsPopOpen && (!state.isPlaying || (nowPerfRts - lastPlanetCardRenderTs) > 250)) {
        lastPlanetCardRenderTs = nowPerfRts;
        renderPlanetCards();
      }
    } else if (state.activeTab === 'analysis') {
      drawDiurnalChart(rts);
      drawAnalemmaChart();
    } else if (state.activeTab === 'practice') {
      drawBlindSkyChart();
    }
  }

  let lastRtsCalcTs = 0;
  let lastRtsResult = null;
  let hudNodes = null;

  function ensureCornerHudNodes() {
    if (hudNodes || !el.cornerCoordHud) return hudNodes;
    el.cornerCoordHud.replaceChildren();

    const contentWrap = document.createElement('div');
    contentWrap.className = 'stage-info-content';

    const ph = document.createElement('span');
    ph.className = 'stage-info-placeholder hidden';
    ph.textContent = 'ยังไม่ได้เลือกวัตถุเป้าหมาย — คลิกดาวบนทรงกลม หรือเลือกจากแถบตั้งค่า';

    const line1 = document.createElement('div');
    line1.className = 'stage-info-item';
    const l1Icon = document.createElement('span');
    l1Icon.className = 'hud-mono';
    const l1Name = document.createElement('strong');
    const l1Coords = document.createElement('span');
    l1Coords.className = 'hud-mono';
    line1.append(l1Icon, ' ', l1Name, ' ', l1Coords);

    const line2 = document.createElement('div');
    line2.className = 'stage-info-item';
    line2.style.color = '#7dd3fc';
    const l2Span = document.createElement('span');
    l2Span.className = 'hud-mono';
    line2.appendChild(l2Span);

    const line3 = document.createElement('div');
    line3.className = 'stage-info-item stage-info-sunmoon';
    line3.style.color = '#fdba74';
    const l3Span = document.createElement('span');
    l3Span.className = 'hud-mono';
    line3.appendChild(l3Span);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.id = 'sphereTargetCloseBtn';
    closeBtn.className = 'stage-info-close';
    closeBtn.setAttribute('data-tooltip', 'ปิดการเลือกวัตถุเป้าหมาย');
    closeBtn.setAttribute('data-tooltip-kbd', 'Esc');
    closeBtn.setAttribute('aria-label', 'ปิดการเลือกวัตถุเป้าหมาย');
    closeBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      clearTargetSelection();
    });

    contentWrap.append(ph, line1, line2, line3);
    el.cornerCoordHud.append(contentWrap, closeBtn);
    hudNodes = { ph, line1, l1Icon, l1Name, l1Coords, line2, l2Span, line3, l3Span, closeBtn };
    return hudNodes;
  }

  function updateCornerCoordHud() {
    const pos = state.coordPos;
    if (pos === 'sphere' || pos === 'hidden') {
      el.cornerCoordHud.classList.add('hidden');
      return;
    }

    const n = ensureCornerHudNodes();
    if (!n) return;

    el.cornerCoordHud.classList.remove('hidden', 'is-above', 'is-below', 'is-empty');
    el.cornerCoordHud.classList.add(pos === 'below' ? 'is-below' : 'is-above');

    const sunAltPrefix = state.sunAltDeg >= 0 ? '+' : '';
    const moonAltPrefix = state.moonAltDeg >= 0 ? '+' : '';
    n.l3Span.textContent = `อาทิตย์ Alt ${sunAltPrefix}${state.sunAltDeg.toFixed(1)}° • จันทร์ ${(state.moonIllumFrac * 100).toFixed(0)}% Alt ${moonAltPrefix}${state.moonAltDeg.toFixed(1)}°`;

    if (state.targetHidden) {
      el.cornerCoordHud.classList.add('is-empty');
      n.ph.classList.remove('hidden');
      n.line1.classList.add('hidden');
      n.line2.classList.add('hidden');
      n.closeBtn.classList.add('hidden');
      return;
    }

    n.ph.classList.add('hidden');
    n.line1.classList.remove('hidden');
    n.line2.classList.remove('hidden');
    n.closeBtn.classList.remove('hidden');

    const isSunTarget = state.selectedStarId === 'sun';
    const isMoonTarget = state.selectedStarId === 'moon';
    const starTitle = getTargetDisplayName();
    const targetIconSvg = isSunTarget
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true" style="vertical-align:-1px"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/></svg>'
      : (isMoonTarget
        ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-1px"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>'
        : '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style="vertical-align:-1px"><path d="m12 2 2.9 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l7.1-1.01L12 2z"/></svg>');
    const haHms = degToHmsParts(state.haDeg);
    const altPrefix = state.altDeg >= 0 ? '+' : '';
    const dispAlt = state.useRefraction ? state.altDeg : state.altGeomDeg;
    const zDeg = 90 - dispAlt;

    n.line1.style.color = state.altDeg >= 0 ? '#fde047' : '#fca5a5';
    n.l1Icon.innerHTML = targetIconSvg;
    n.l1Name.textContent = starTitle;
    n.l1Coords.textContent = `Az ${state.azDeg.toFixed(1)}° | Alt ${altPrefix}${dispAlt.toFixed(1)}°`;
    setHmsText(n.l2Span, `HA ${pad2(haHms.h)}h ${pad2(haHms.m)}m (${state.haDeg.toFixed(1)}°) | ${state.useRefraction ? 'z' : 'z₀'} ${zDeg.toFixed(1)}°`);
  }



  const sphereRenderer = sphere3dMod.createRenderer({
    state,
    el,
    astro,
    catalogs,
    getTargetDisplayName,
    getObjectLiveCoords
  });
  const { drawCelestialSphere, drawLabelPill } = sphereRenderer;

  const chartsRenderer = chartsMod.createChartsRenderer({
    state,
    el,
    astro,
    catalogs,
    drawLabelPill,
    setConversionDirection: (dir) => setConversionDirection(dir),
    updateStarMetaUI: () => updateStarMetaUI(),
    renderOutputs
  });
  const {
    drawAllSkyChart,
    renderPlanetCards,
    drawDiurnalChart,
    drawAnalemmaChart
  } = chartsRenderer;

  const lessonsQuiz = lessonsQuizMod.createLessonsQuizController({
    state,
    el,
    astro,
    catalogs,
    setConversionDirection: (dir) => setConversionDirection(dir),
    setTimeMode: (mode) => setTimeMode(mode),
    setRefraction: (enabled) => setRefraction(enabled),
    markCustomLocation: () => markCustomLocation(),
    syncEqInputsFromState,
    updateStarMetaUI: () => updateStarMetaUI(),
    applySpherePreset: (name) => applySpherePreset(name),
    setSphereViewMode: (mode) => setSphereViewMode(mode),
    enable3DConstellations: (names) => {
      if (Array.isArray(names) && names.length > 0) {
        state.selected3DConstellations = new Set(names);
      }
      state.show3DConstellations = true;
      sync3DConstellationsUI();
    },
    switchTab: (which) => switchTab(which),
    renderOutputs
  });
  const {
    renderLessonsUI,
    generateNewCalcQuiz,
    generateNewBlindChart,
    drawBlindSkyChart
  } = lessonsQuiz;

  let sphereRedrawPending = false;
  function requestSphereRedraw() {
    if (sphereRedrawPending) return;
    sphereRedrawPending = true;
    requestAnimationFrame(() => {
      sphereRedrawPending = false;
      drawCelestialSphere();
    });
  }

  const activePointers = new Map();
  let lastPinchDist = null;
  let lastX = 0;
  let lastY = 0;
  let sphereDownPt = null;
  let pinchedDuringGesture = false;

  el.canvasStage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) {
      sphereDownPt = null;
      return;
    }
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      el.canvasStage.setPointerCapture(e.pointerId);
    } catch (_err) {}
    if (activePointers.size === 1) {
      lastX = e.clientX;
      lastY = e.clientY;
      lastPinchDist = null;
      pinchedDuringGesture = false;
      sphereDownPt = { x: e.clientX, y: e.clientY, id: e.pointerId };
    } else if (activePointers.size >= 2) {
      pinchedDuringGesture = true;
      sphereDownPt = null;
      const pts = Array.from(activePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    }
  });

  el.canvasStage.addEventListener('pointermove', (e) => {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 1 && !pinchedDuringGesture) {
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      if (state.sphereViewMode === 'inside') {
        const rect = el.canvas.getBoundingClientRect();
        const baseLen = Math.max(200, Math.min(rect.width || 360, rect.height || 360));
        const sens = 1 / (baseLen * 0.45 * state.camZoom);
        const azScale = 1 / Math.max(0.25, Math.cos(state.insideAlt));
        state.insideAz = mod360((state.insideAz * RAD2DEG) - dx * sens * azScale * RAD2DEG) * DEG2RAD;
        state.insideAlt = clamp(state.insideAlt + dy * sens, -82 * DEG2RAD, 85 * DEG2RAD);
        syncSphereControlHint();
      } else {
        state.camAz = state.camAz - dx * 0.009;
        state.camEl = clamp(state.camEl + dy * 0.008, getMinCamEl(), 1.35);
      }
      requestSphereRedraw();
    } else if (activePointers.size >= 2) {
      const pts = Array.from(activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist && dist > 10) {
        state.camZoom = clamp(state.camZoom * (dist / lastPinchDist), 0.65, 2.2);
        syncSphereControlHint();
        requestSphereRedraw();
      }
      lastPinchDist = dist;
    }
  });

  function endPointer(e) {
    const wasSingleTap = !pinchedDuringGesture && sphereDownPt && sphereDownPt.id === e.pointerId && e.type === 'pointerup';
    activePointers.delete(e.pointerId);
    if (activePointers.size === 1) {
      const rem = Array.from(activePointers.values())[0];
      lastX = rem.x;
      lastY = rem.y;
      lastPinchDist = null;
    } else if (activePointers.size === 0) {
      lastPinchDist = null;
      if (wasSingleTap) {
        const moved = Math.hypot(e.clientX - sphereDownPt.x, e.clientY - sphereDownPt.y);
        if (moved <= 6) {
          const rect = el.canvas.getBoundingClientRect();
          const mx = e.clientX - rect.left;
          const my = e.clientY - rect.top;
          let best = null;
          let bestDist = 18;
          sphereRenderer.getLast3DHitItems().forEach((it) => {
            const d = Math.hypot(it.px - mx, it.py - my);
            if (d < bestDist) { bestDist = d; best = it; }
          });
          if (best && best.kind === 'preset') {
            selectPresetObjectById(best.id, { aimCamera: false });
          } else if (best && best.kind === 'skyStar') {
            selectSkyStarKey(best.key, undefined, { aimCamera: false });
          } else if (!state.targetHidden) {
            clearTargetSelection();
          }
        }
      }
      sphereDownPt = null;
      pinchedDuringGesture = false;
    }
  }
  el.canvasStage.addEventListener('pointerup', endPointer);
  el.canvasStage.addEventListener('pointercancel', endPointer);
  el.canvasStage.addEventListener('lostpointercapture', endPointer);

  el.canvasStage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.09 : 0.92;
    state.camZoom = clamp(state.camZoom * factor, 0.65, 2.2);
    syncSphereControlHint();
    requestSphereRedraw();
  }, { passive: false });

  function getInsideFovDeg() {
    return Math.round(4 * Math.atan(0.5 / (0.88 * state.camZoom)) * RAD2DEG);
  }

  function syncSphereControlHint() {
    const azDeg = mod360(state.insideAz * RAD2DEG);
    const altDeg = state.insideAlt * RAD2DEG;
    const altTxt = `${altDeg >= 0 ? '+' : ''}${altDeg.toFixed(0)}°`;
    const fovDeg = getInsideFovDeg();
    if (el.insideHeadingChip) {
      el.insideHeadingChip.textContent = (window.innerWidth < 520)
        ? `${compassShort(azDeg)} ${azDeg.toFixed(0)}°`
        : `${compassShort(azDeg)} ${azDeg.toFixed(0)}° • เงย ${altTxt} • FOV ${fovDeg}°`;
    }
    if (!el.sphereControlHint) return;
    if (state.sphereViewMode === 'inside') {
      el.sphereControlHint.textContent = `มองทิศ ${compassShort(azDeg)} ${azDeg.toFixed(0)}° • เงย ${altTxt} • มุมมอง ${fovDeg}°`;
    } else {
      el.sphereControlHint.textContent = 'ลากเพื่อหมุน • คลิกวัตถุเพื่อเลือก • เลื่อนซูม';
    }
  }

  function aimInsideCameraTo(azDeg, altDeg) {
    state.insideAz = mod360(azDeg) * DEG2RAD;
    state.insideAlt = clamp(altDeg, -82, 85) * DEG2RAD;
    syncSphereControlHint();
  }

  function aimInsideCameraToTarget() {
    if (state.sphereViewMode !== 'inside') return;
    if (!state.targetHidden && state.altDeg > -2) {
      aimInsideCameraTo(state.azDeg, clamp(state.altDeg, 12, 82));
    } else {
      aimInsideCameraTo(state.latDeg < 0 ? 0 : 180, 22);
    }
  }

  function setSphereViewMode(mode) {
    const valid = (mode === 'inside' || mode === 'ncp-earth') ? mode : 'outside';
    const isInside = valid === 'inside';
    const isNcpEarth = valid === 'ncp-earth';
    state.sphereViewMode = valid;
    if (isInside) {
      aimInsideCameraToTarget();
    } else if (isNcpEarth) {
      state.sphereShapeMode = 'full';
      const sf = document.getElementById('shapeFullBtn');
      const sd = document.getElementById('shapeDomeBtn');
      if (sf) { sf.classList.add('active'); sf.setAttribute('aria-pressed', 'true'); }
      if (sd) { sd.classList.remove('active'); sd.setAttribute('aria-pressed', 'false'); }
      state.camAz = -0.86;
      state.camEl = 0.24;
      state.camZoom = 1.0;
    }
    if (el.sphereStageShell) {
      el.sphereStageShell.classList.toggle('is-inside-mode', isInside);
      el.sphereStageShell.classList.toggle('is-ncp-earth-mode', isNcpEarth);
    }
    document.body.classList.toggle('sph-view-inside', isInside);
    const constPop = document.getElementById('sphereConstPopover');
    const constPopTitle = document.getElementById('sphereConstPopoverTitle');
    const constBtnLbl = document.getElementById('sphereConstBtnLabel');
    if (constPop) constPop.classList.toggle('is-inside-mode', isInside);
    if (constPopTitle) constPopTitle.textContent = isInside ? 'ป้าย & เส้นท้องฟ้าจริง' : 'กลุ่มดาวสำคัญบนทรงกลม';
    if (constBtnLbl) constBtnLbl.textContent = isInside ? 'ป้าย/เส้น' : 'กลุ่มดาว';
    if (el.sphereShapeSwitch) {
      el.sphereShapeSwitch.hidden = isInside || isNcpEarth;
    }
    if (el.sphFirstTimeTip) {
      let tipDismissed = false;
      try { tipDismissed = localStorage.getItem('sph_tip_dismissed_v1') === '1'; } catch {}
      if (isInside) {
        el.sphFirstTimeTip.hidden = true;
      } else if (!tipDismissed) {
        el.sphFirstTimeTip.hidden = false;
      }
    }
    if (el.viewModeOutsideBtn) {
      const act = valid === 'outside';
      el.viewModeOutsideBtn.classList.toggle('active', act);
      el.viewModeOutsideBtn.setAttribute('aria-pressed', String(act));
    }
    if (el.viewModeInsideBtn) {
      el.viewModeInsideBtn.classList.toggle('active', isInside);
      el.viewModeInsideBtn.setAttribute('aria-pressed', String(isInside));
    }
    if (el.viewModeNcpEarthBtn) {
      el.viewModeNcpEarthBtn.classList.toggle('active', isNcpEarth);
      el.viewModeNcpEarthBtn.setAttribute('aria-pressed', String(isNcpEarth));
    }
    if (el.fsViewModeToggleBtn) {
      el.fsViewModeToggleBtn.setAttribute('aria-pressed', String(isInside));
    }
    syncSphereControlHint();
    syncContextualControls();
    requestSphereRedraw();
  }

  const hideModeTooltip = (btn) => {
    try { btn?.blur?.(); } catch {}
    try { document.getElementById('appTooltip')?.hidePopover?.(); } catch {}
    const tt = document.getElementById('appTooltip');
    if (tt) tt.classList.remove('is-visible', 'is-open');
  };
  if (el.viewModeOutsideBtn) el.viewModeOutsideBtn.addEventListener('click', () => { hideModeTooltip(el.viewModeOutsideBtn); setSphereViewMode('outside'); });
  if (el.viewModeInsideBtn) el.viewModeInsideBtn.addEventListener('click', () => { hideModeTooltip(el.viewModeInsideBtn); setSphereViewMode('inside'); });
  if (el.viewModeNcpEarthBtn) el.viewModeNcpEarthBtn.addEventListener('click', () => { hideModeTooltip(el.viewModeNcpEarthBtn); setSphereViewMode('ncp-earth'); });
  if (el.fsViewModeToggleBtn) {
    el.fsViewModeToggleBtn.addEventListener('click', () => {
      setSphereViewMode(state.sphereViewMode === 'inside' ? 'outside' : 'inside');
    });
  }
  if (el.insideCompassBar) {
    el.insideCompassBar.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-compass]');
      if (!btn) return;
      const dir = btn.getAttribute('data-compass');
      if (dir === 'N') aimInsideCameraTo(0, 22);
      else if (dir === 'E') aimInsideCameraTo(90, 22);
      else if (dir === 'S') aimInsideCameraTo(180, 22);
      else if (dir === 'W') aimInsideCameraTo(270, 22);
      else if (dir === 'Z') aimInsideCameraTo(state.insideAz * RAD2DEG, 84);
      else if (dir === 'target') {
        if (state.targetHidden) {
          state.targetHidden = false;
          renderOutputs();
        }
        if (!state.targetHidden) {
          aimInsideCameraToTarget();
        }
      }
      requestSphereRedraw();
    });
  }

  el.canvas.addEventListener('keydown', (e) => {
    const step = 0.08;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (state.sphereViewMode === 'inside') { state.insideAz = mod360((state.insideAz * RAD2DEG) - step * RAD2DEG) * DEG2RAD; syncSphereControlHint(); }
      else state.camAz += step;
      requestSphereRedraw();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (state.sphereViewMode === 'inside') { state.insideAz = mod360((state.insideAz * RAD2DEG) + step * RAD2DEG) * DEG2RAD; syncSphereControlHint(); }
      else state.camAz -= step;
      requestSphereRedraw();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (state.sphereViewMode === 'inside') { state.insideAlt = clamp(state.insideAlt + step, -82 * DEG2RAD, 85 * DEG2RAD); syncSphereControlHint(); }
      else state.camEl = clamp(state.camEl + step, getMinCamEl(), 1.35);
      requestSphereRedraw();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (state.sphereViewMode === 'inside') { state.insideAlt = clamp(state.insideAlt - step, -82 * DEG2RAD, 85 * DEG2RAD); syncSphereControlHint(); }
      else state.camEl = clamp(state.camEl - step, getMinCamEl(), 1.35);
      requestSphereRedraw();
    } else if (e.key === '+' || e.key === '=') { e.preventDefault(); state.camZoom = clamp(state.camZoom * 1.1, 0.65, 2.2); syncSphereControlHint(); requestSphereRedraw(); }
    else if (e.key === '-') { e.preventDefault(); state.camZoom = clamp(state.camZoom / 1.1, 0.65, 2.2); syncSphereControlHint(); requestSphereRedraw(); }
    else if (e.key === '0') {
      e.preventDefault();
      if (state.sphereViewMode === 'inside') { aimInsideCameraTo(state.latDeg < 0 ? 0 : 180, 25); }
      else { state.camAz = 132 * DEG2RAD; state.camEl = 24 * DEG2RAD; }
      state.camZoom = 1.0;
      syncSphereControlHint();
      requestSphereRedraw();
    } else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); toggleStageFullscreen(el.sphereStageShell || el.canvasStage, el.sphereFullscreenBtn); }
  });

  el.zoomInBtn.addEventListener('click', () => {
    state.camZoom = clamp(state.camZoom * 1.15, 0.65, 2.2);
    syncSphereControlHint();
    drawCelestialSphere();
  });

  el.zoomOutBtn.addEventListener('click', () => {
    state.camZoom = clamp(state.camZoom / 1.15, 0.65, 2.2);
    syncSphereControlHint();
    drawCelestialSphere();
  });

  el.resetCamBtn.addEventListener('click', () => {
    if (state.sphereViewMode === 'inside') {
      aimInsideCameraToTarget();
    } else if (state.sphereViewMode === 'ncp-earth') {
      state.camAz = -0.86;
      state.camEl = 0.24;
    } else {
      state.camAz = 132 * DEG2RAD;
      state.camEl = 24 * DEG2RAD;
    }
    state.camZoom = 1.0;
    syncSphereControlHint();
    drawCelestialSphere();
  });

  let resizeRaf = 0;
  const scheduleResizeRender = () => {
    if (resizeRaf) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = 0;
      syncSphereControlHint();
      renderOutputs();
    });
  };
  window.addEventListener('resize', scheduleResizeRender);
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(scheduleResizeRender);
    ro.observe(el.canvasStage);
    if (el.allSkyStage) ro.observe(el.allSkyStage);
    const phStageEl = document.getElementById('polarisHuntStage');
    if (phStageEl) ro.observe(phStageEl);
  }

  // Fullscreen Stage Support (3D Sphere & 2D All-Sky Chart)
  function syncFullscreenUI() {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
    const sphereTarget = el.sphereStageShell || el.canvasStage;
    const allSkyTarget = el.allSkyStageShell || el.allSkyStage;
    const sphereFs = fsEl === sphereTarget || (sphereTarget && sphereTarget.classList.contains('stage-pseudo-fullscreen'));
    const allSkyFs = fsEl === allSkyTarget || (allSkyTarget && allSkyTarget.classList.contains('stage-pseudo-fullscreen'));
    if (el.sphereFullscreenBtn) el.sphereFullscreenBtn.setAttribute('aria-pressed', String(Boolean(sphereFs)));
    if (el.allSkyFullscreenBtn) el.allSkyFullscreenBtn.setAttribute('aria-pressed', String(Boolean(allSkyFs)));
    if (sphereFs && el.canvas) {
      requestAnimationFrame(() => el.canvas.focus({ preventScroll: true }));
    }
    scheduleResizeRender();
  }

  function toggleStageFullscreen(stageEl, btnEl) {
    if (!stageEl) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement || null;
    if (fsEl === stageEl) {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      return;
    }
    if (stageEl.classList.contains('stage-pseudo-fullscreen')) {
      stageEl.classList.remove('stage-pseudo-fullscreen');
      syncFullscreenUI();
      return;
    }
    if (stageEl.requestFullscreen) {
      stageEl.requestFullscreen().catch(() => {
        stageEl.classList.add('stage-pseudo-fullscreen');
        syncFullscreenUI();
      });
    } else if (stageEl.webkitRequestFullscreen) {
      stageEl.webkitRequestFullscreen();
    } else {
      stageEl.classList.add('stage-pseudo-fullscreen');
      syncFullscreenUI();
    }
    if (btnEl) btnEl.blur();
  }

  if (el.sphereFullscreenBtn) {
    el.sphereFullscreenBtn.addEventListener('click', () => toggleStageFullscreen(el.sphereStageShell || el.canvasStage, el.sphereFullscreenBtn));
  }
  if (el.allSkyFullscreenBtn) {
    el.allSkyFullscreenBtn.addEventListener('click', () => toggleStageFullscreen(el.allSkyStageShell || el.allSkyStage, el.allSkyFullscreenBtn));
  }
  document.addEventListener('fullscreenchange', syncFullscreenUI);
  document.addEventListener('webkitfullscreenchange', syncFullscreenUI);

  // Quick Guide Modal Dialog (Modern Web Guidance)
  if (el.openGuideBtn && el.guideDialog) {
    el.openGuideBtn.addEventListener('click', () => {
      if (typeof el.guideDialog.showModal === 'function') {
        if (!el.guideDialog.open) el.guideDialog.showModal();
      } else {
        el.guideDialog.setAttribute('open', '');
      }
    });
    el.guideDialog.addEventListener('close', () => {
      el.guideDialog.returnValue = '';
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const isOutsideDialog = (e, dlg) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      el.guideDialog.addEventListener('pointerdown', (e) => {
        pressedOutside = isOutsideDialog(e, el.guideDialog);
      });
      el.guideDialog.addEventListener('pointerup', (e) => {
        if (pressedOutside && isOutsideDialog(e, el.guideDialog)) el.guideDialog.close();
      });
    }
  }

  // Fallback for Popover API in older browsers lacking HTMLElement.prototype.popover
  if (!Object.hasOwn(HTMLElement.prototype, 'popover')) {
    document.querySelectorAll('[popovertarget]').forEach((trigger) => {
      const targetId = trigger.getAttribute('popovertarget');
      const pop = targetId ? document.getElementById(targetId) : null;
      if (!pop) return;
      const action = trigger.getAttribute('popovertargetaction') || 'toggle';
      trigger.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (action === 'hide') pop.classList.remove('is-popover-open');
        else if (action === 'show') pop.classList.add('is-popover-open');
        else pop.classList.toggle('is-popover-open');
      });
    });
    document.addEventListener('click', (ev) => {
      document.querySelectorAll('.layers-popover.is-popover-open').forEach((pop) => {
        if (!pop.contains(ev.target)) pop.classList.remove('is-popover-open');
      });
    });
  }

  // ==========================================================
  // Theme, Sidebar & Tab Switching
  // ==========================================================
  function getVisualMode() {
    const rootEl = document.documentElement;
    if (rootEl.getAttribute('data-theme') === 'night-vision') return 'night-vision';
    if (rootEl.getAttribute('data-color-mode') === 'light') return 'light';
    return 'dark';
  }

  let savedSkyColorMode = state.skyColorMode || 'dark';

  function syncMoonPhaseSvgPalette(mode) {
    const svg = document.getElementById('moonPhaseSvg');
    if (!svg) return;
    const baseCircle = svg.querySelector('circle');
    if (mode === 'night-vision') {
      if (baseCircle) {
        baseCircle.setAttribute('fill', '#1c0303');
        baseCircle.setAttribute('stroke', '#991b1b');
      }
      if (el.moonLitPath) el.moonLitPath.setAttribute('fill', '#dc2626');
    } else if (mode === 'light') {
      if (baseCircle) {
        baseCircle.setAttribute('fill', '#cbd5e1');
        baseCircle.setAttribute('stroke', '#475569');
      }
      if (el.moonLitPath) el.moonLitPath.setAttribute('fill', '#fef9c3');
    } else {
      if (baseCircle) {
        baseCircle.setAttribute('fill', '#1e293b');
        baseCircle.setAttribute('stroke', '#475569');
      }
      if (el.moonLitPath) el.moonLitPath.setAttribute('fill', '#f8fafc');
    }
  }

  function applyTheme(themeName) {
    const isDark = themeName === 'dark';
    const rootEl = document.documentElement;
    if (rootEl.getAttribute('data-theme') !== 'night-vision') {
      rootEl.setAttribute('data-color-mode', isDark ? 'dark' : 'light');
    }
    state.theme = getVisualMode();
    if (el.themeToggleBtn) {
      el.themeToggleBtn.setAttribute('aria-pressed', String(isDark));
    }
    if (el.themeToggleIcon) el.themeToggleIcon.textContent = isDark ? 'โหมดสว่าง' : 'โหมดมืด';
    if (el.themeToggleLabel) el.themeToggleLabel.textContent = isDark ? 'โหมดสว่าง' : 'โหมดมืด';
    syncMoonPhaseSvgPalette(state.theme);
  }

  // Sync initial visual mode from Aurora Shell (data-color-mode / data-theme="night-vision")
  state.theme = getVisualMode();
  if (state.theme === 'light') {
    state.skyColorMode = 'white';
    savedSkyColorMode = 'white';
    el.skyModeDarkBtn?.classList.remove('active');
    el.skyModeWhiteBtn?.classList.add('active');
    el.allSkyCanvas?.parentElement?.classList.add('white-mode');
    el.allSkyStageShell?.classList.add('white-mode');
  }
  syncMoonPhaseSvgPalette(state.theme);

  if (el.themeToggleBtn) {
    el.themeToggleBtn.addEventListener('click', () => {
      const nextTheme = getVisualMode() === 'dark' ? 'light' : 'dark';
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.setAttribute('data-color-mode', nextTheme);
      try { localStorage.setItem('theme', nextTheme); localStorage.setItem('gg_color_mode', nextTheme); localStorage.setItem(STORAGE_KEY_THEME, nextTheme); } catch (_e) {}
    });
  }

  // Watch data-color-mode & data-theme changes from Aurora Shell buttons
  const themeObserver = new MutationObserver(() => {
    const prevMode = state.theme;
    const nextMode = getVisualMode();
    if (prevMode === nextMode) return;
    state.theme = nextMode;

    if (nextMode === 'night-vision') {
      savedSkyColorMode = state.skyColorMode;
      el.allSkyCanvas?.parentElement?.classList.remove('white-mode');
      el.allSkyStageShell?.classList.remove('white-mode');
    } else if (prevMode === 'night-vision') {
      const targetSky = nextMode === 'light' ? 'white' : 'dark';
      state.skyColorMode = savedSkyColorMode || targetSky;
      const isW = state.skyColorMode === 'white';
      el.skyModeDarkBtn?.classList.toggle('active', !isW);
      el.skyModeWhiteBtn?.classList.toggle('active', isW);
      el.allSkyCanvas?.parentElement?.classList.toggle('white-mode', isW);
      el.allSkyStageShell?.classList.toggle('white-mode', isW);
    } else {
      const isW = nextMode === 'light';
      state.skyColorMode = isW ? 'white' : 'dark';
      savedSkyColorMode = state.skyColorMode;
      el.skyModeDarkBtn?.classList.toggle('active', !isW);
      el.skyModeWhiteBtn?.classList.toggle('active', isW);
      el.allSkyCanvas?.parentElement?.classList.toggle('white-mode', isW);
      el.allSkyStageShell?.classList.toggle('white-mode', isW);
    }

    syncMoonPhaseSvgPalette(nextMode);
    if (el.themeToggleBtn) {
      el.themeToggleBtn.setAttribute('aria-pressed', String(nextMode === 'dark'));
    }
    requestAnimationFrame(() => renderOutputs());
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-color-mode', 'data-theme']
  });

  function closeMobileSidebar() {
    document.body.classList.remove('mobile-sidebar-open');
    const isDesktop = window.matchMedia('(min-width: 1100px) and (min-height: 600px)').matches;
    if (!isDesktop && window.__ggSidebarCtrl) {
      window.__ggSidebarCtrl.setOpen(false);
    }
    if (el.mobileOpenSidebarBtn) el.mobileOpenSidebarBtn.setAttribute('aria-expanded', 'false');
  }

  // Sidebar open/close/backdrop events are managed by share/aurora-sidebar.js (no duplicate listeners)
  if (el.mobileOpenSidebarBtn) {
    el.mobileOpenSidebarBtn.addEventListener('click', () => {
      window.__ggSidebarCtrl?.setOpen(true);
      el.mobileOpenSidebarBtn.setAttribute('aria-expanded', 'true');
    });
  }

  function syncTargetToggleUI() {
    const isVisible = !state.targetHidden;
    const chkTarget = document.getElementById('chkShowTarget');
    if (chkTarget) chkTarget.checked = isVisible;
    const eyeBtn = document.getElementById('sphHudTargetToggleBtn');
    const skyEyeBtn = document.getElementById('allSkyToggleTargetBtn');
    for (const eb of [eyeBtn, skyEyeBtn]) {
      if (!eb) continue;
      eb.setAttribute('aria-pressed', String(isVisible));
      const onSvg = eb.querySelector('.sph-eye-on');
      const offSvg = eb.querySelector('.sph-eye-off');
      if (onSvg) onSvg.toggleAttribute('hidden', !isVisible);
      if (offSvg) offSvg.toggleAttribute('hidden', isVisible);
      eb.classList.toggle('is-muted', !isVisible);
    }
    const sphClearBtn = document.getElementById('sphHudClearTargetBtn');
    const skyClearBtn = document.getElementById('allSkyClearTargetBtn');
    const sphMobClearBtn = document.getElementById('sphMobileClearTargetBtn');
    const sphDetailsClearBtn = document.getElementById('sphDetailsClearTargetBtn');
    const isHidden = Boolean(state.targetHidden);
    if (sphClearBtn) sphClearBtn.toggleAttribute('hidden', isHidden);
    if (skyClearBtn) skyClearBtn.toggleAttribute('hidden', isHidden);
    if (sphMobClearBtn) sphMobClearBtn.toggleAttribute('hidden', isHidden);
    if (sphDetailsClearBtn) sphDetailsClearBtn.toggleAttribute('hidden', isHidden);
  }

  function syncImmersiveHudPills() {
    const sphTxt = document.getElementById('sphHudSummaryText');
    const sphMobTxt = document.getElementById('sphMobileStarChipText');
    const skyTxt = document.getElementById('allSkyHudSummaryText');
    if (!sphTxt && !skyTxt && !sphMobTxt) return;

    const rawName = (el.starPresetSelect && el.starPresetSelect.selectedOptions?.[0]?.textContent) || '';
    const shortName = state.customTargetLabel || rawName.split(/[—•(]/)[0].trim() || 'เป้าหมาย';
    const azTxt = el.resAzDeg?.textContent?.trim() || '0.0°';
    const altTxt = el.resAltDeg?.textContent?.trim() || '0.0°';
    const statusRaw = el.resHorizonStatus?.textContent || '';
    const statusShort = /เหนือขอบฟ้า/.test(statusRaw) ? 'เหนือขอบฟ้า' : (/ใต้ขอบฟ้า|ลับขอบฟ้า/.test(statusRaw) ? 'ลับขอบฟ้า' : '');
    const rtsTxt = el.resRtsHeadline?.textContent?.trim() || '';

    if (sphMobTxt) {
      sphMobTxt.textContent = state.targetHidden ? 'ซ่อนเป้าหมาย' : `${shortName} (${altTxt})`;
    }

    if (sphTxt) {
      if (state.targetHidden) {
        sphTxt.textContent = 'ยังไม่ได้เลือกวัตถุ • แตะดาวเพื่อดูพิกัด';
      } else {
        const parts = [shortName, `Az ${azTxt}`, `Alt ${altTxt}${statusShort ? ` (${statusShort})` : ''}`];
        if (rtsTxt && rtsTxt !== '— • — • —') parts.push(rtsTxt);
        sphTxt.textContent = parts.join(' • ');
      }
    }

    if (skyTxt) {
      const locTxt = (el.gpsStatusHint?.textContent?.trim()) || 'กรุงเทพฯ';
      const dateVal = el.obsDate?.value || '';
      const timeVal = (el.obsTime?.value || '').slice(0, 5);
      const dtTxt = [dateVal, timeVal ? `${timeVal} น.` : ''].filter(Boolean).join(' ');
      const parts = [locTxt];
      if (dtTxt) parts.push(dtTxt);
      if (!state.targetHidden && state.skyShowStarNames) {
        parts.push(`${shortName} (Alt ${altTxt})`);
      }
      skyTxt.textContent = parts.join(' • ');
    }
  }

  function initHudPillClicks() {
    const sphPill = document.getElementById('sphHudPill');
    const sphPop = document.getElementById('sphDetailsPopover');
    sphPill?.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      try { sphPop?.togglePopover?.(); } catch (_err) {}
    });
    const skyPill = document.getElementById('allSkyHudPill');
    const skyPop = document.getElementById('allSkyPlanetsPopover');
    skyPill?.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      try { skyPop?.togglePopover?.(); } catch (_err) {}
    });
  }
  initHudPillClicks();

  const SPH_CONTEXT_META = {
    'gui-outside': { title: 'ทรงกลมผู้สังเกต', eq: 'Alt–Az / RA–Dec • โดมขอบฟ้า', rev: 'Az–Alt → RA–Dec • แปลงย้อนกลับ' },
    'gui-inside': { title: 'ท้องฟ้าจริง (จากศูนย์กลาง)', eq: 'Alt–Az / RA–Dec • แสดงดาวจริง & ทางช้างเผือก', rev: 'Az–Alt → RA–Dec • ชี้ตำแหน่งบนฟ้าจริง' },
    'gui-ncp': { title: 'โลก (แกนเหนือตั้งตรง)', eq: 'ขั้วฟ้าเหนือสูงเท่าละติจูด φ', rev: 'ขั้วฟ้าเหนือสูงเท่าละติจูด φ • แปลงย้อนกลับ' },
    allsky: { title: 'แผนที่ดาว 2 มิติ', eq: 'ฉายภาพ Stereographic • 88 กลุ่มดาว', rev: 'ฉายภาพ Stereographic • ขอบฟ้า → ศูนย์สูตร' },
    polarishunt: { title: 'ล่าดาวเหนือ & สเกล 10°', eq: 'Alt(Polaris) ≈ φ • ปรับค่าที่แถบเหนือแผนที่', rev: 'Alt(Polaris) ≈ φ • ปรับค่าที่แถบเหนือแผนที่' },
    analysis: { title: 'เวลาขึ้น–ตก & Analemma', eq: 'LST, LMT, LAST • สมการเวลา EoT', rev: 'LST, LMT, LAST • สมการเวลา EoT' },
    lessons: { title: 'บทเรียนโต้ตอบ', eq: 'กดปุ่มจำลองในบทเรียนเพื่อเปิดภาพ', rev: 'กดปุ่มจำลองในบทเรียนเพื่อเปิดภาพ' },
    practice: { title: 'แบบฝึกหัดคำนวณ & แผนที่ใบ้', eq: 'ฝึกแก้โจทย์และส่งไปจำลองบนทรงกลม', rev: 'ฝึกแก้โจทย์และส่งไปจำลองบนทรงกลม' }
  };

  function getCurrentParamSubview() {
    if (state.activeTab === 'allsky') {
      return state.allSkySubMode === 'polarishunt' ? 'polarishunt' : 'allsky';
    }
    if (state.activeTab === 'analysis') return 'analysis';
    if (state.activeTab === 'lessons') return 'lessons';
    if (state.activeTab === 'practice') return 'practice';
    if (state.sphereViewMode === 'inside') return 'gui-inside';
    if (state.sphereViewMode === 'ncp-earth') return 'gui-ncp';
    return 'gui-outside';
  }

  function syncContextualControls() {
    const subview = getCurrentParamSubview();
    document.body.dataset.paramSubview = subview;

    document.querySelectorAll('[data-param-subview]').forEach((node) => {
      const tokens = (node.getAttribute('data-param-subview') || '').split(/\s+/).filter(Boolean);
      const visible = tokens.includes(subview);
      node.hidden = !visible;
    });

    const isClock = state.timeMode === 'clock';
    document.querySelectorAll('[data-sph-clock-only="true"]').forEach((node) => {
      const keepOnAnalysis = node.getAttribute('data-sph-lon-field') === 'true' && subview === 'analysis';
      node.hidden = !isClock && !keepOnAnalysis;
    });

    if (el.playTimeBtn) el.playTimeBtn.hidden = true;
    if (el.playLstBtn) el.playLstBtn.hidden = true;

    const meta = SPH_CONTEXT_META[subview] || SPH_CONTEXT_META['gui-outside'];
    const ctxTitle = document.getElementById('sphContextTitle');
    const ctxFormula = document.getElementById('sphContextFormula');
    if (ctxTitle) ctxTitle.textContent = meta.title;
    if (ctxFormula) ctxFormula.textContent = state.convDir === 'horiz2eq' ? meta.rev : meta.eq;

    const tzDetails = document.querySelector('.sph-advanced-details[data-adv-group="tz"]');
    if (tzDetails) {
      const lonField = tzDetails.querySelector('[data-sph-lon-field="true"]');
      const lonVis = Boolean(lonField && !lonField.hidden);
      const clockVis = isClock;
      const logicalCount = (lonVis ? 1 : 0) + (clockVis ? 3 : 0) + 1;
      const lbl = tzDetails.querySelector('.sph-adv-label');
      if (lbl) lbl.textContent = `+ ปัจจัยเพิ่มเติม (${logicalCount})`;

      const locPreset = LOCATION_PRESETS[state.locationId];
      const baseLon = locPreset ? locPreset.lon : 100.5018;
      const baseTz = locPreset ? locPreset.tz : 7;
      let changed = 0;
      if (lonVis && Math.abs(state.lonDeg - baseLon) > 0.05) changed += 1;
      if (clockVis && Math.abs(state.tzOffset - baseTz) > 0.01) changed += 1;
      if (state.simSpeed !== 'normal') changed += 1;
      const badge = tzDetails.querySelector('.sph-adv-badge');
      if (badge) {
        badge.hidden = changed === 0;
        badge.textContent = `ปรับแล้ว ${changed}`;
      }
      if (changed > 0 && !tzDetails.hidden && !tzDetails.dataset.userClosed) {
        tzDetails.open = true;
      }
    }

    const coordsDetails = document.querySelector('.sph-advanced-details[data-adv-group="coords"]');
    if (coordsDetails) {
      const isManual = state.selectedStarId === 'manual' && state.convDir === 'eq2horiz';
      const lbl = coordsDetails.querySelector('.sph-adv-label');
      if (lbl) lbl.textContent = '+ ปัจจัยเพิ่มเติม (2) • RA / Dec';
      const badge = coordsDetails.querySelector('.sph-adv-badge');
      if (badge) {
        badge.hidden = !isManual;
        badge.textContent = isManual ? 'ปรับแล้ว 2' : 'ปรับแล้ว 0';
      }
      if (isManual && !coordsDetails.hidden && !coordsDetails.dataset.userClosed) {
        coordsDetails.open = true;
      }
    }

    const chkAll = document.getElementById('chkShowAllParams');
    if (chkAll && chkAll.checked) {
      document.querySelectorAll('.sph-advanced-details').forEach((d) => {
        if (!d.hidden) d.open = true;
      });
    }
  }
  window.__sphSyncContextualControls = syncContextualControls;

  function pauseIfStaticOrAnalysis() {
    const isStatic = state.activeTab === 'lessons'
      || state.activeTab === 'practice'
      || (state.activeTab === 'allsky' && state.allSkySubMode === 'polarishunt');
    const isNonAnalemmaAnalysis = state.activeTab === 'analysis' && state.simSpeed !== 'sidereal_day';
    if ((isStatic || isNonAnalemmaAnalysis) && state.isPlaying) {
      state.isPlaying = false;
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      lastAnimTs = 0;
      lastAnimHudTs = 0;
      syncPlayButtonsUI();
    }
  }

  document.getElementById('sphCtxBackAllSkyBtn')?.addEventListener('click', () => {
    document.getElementById('phBackAllSkyBtn')?.click();
  });
  document.getElementById('sphCtxJumpGuiBtn')?.addEventListener('click', () => switchTab('gui'));
  document.getElementById('sphCtxJumpSkyBtn')?.addEventListener('click', () => switchTab('allsky'));
  document.querySelectorAll('.sph-advanced-details').forEach((det) => {
    det.addEventListener('toggle', () => {
      if (!det.open && !det.hidden) det.dataset.userClosed = '1';
      else if (det.open) delete det.dataset.userClosed;
    });
  });

  function switchTab(which) {
    state.activeTab = which;
    const isImmersive = which === 'gui' || which === 'allsky';
    const isPhActive = which === 'allsky' && state.allSkySubMode === 'polarishunt';
    document.body.classList.toggle('sph-immersive-tab', isImmersive);
    document.body.classList.toggle('sph-polarishunt-active', isPhActive);
    document.body.setAttribute('data-active-tab', which);
    if (el.panelAllSky) el.panelAllSky.classList.toggle('is-polarishunt-mode', isPhActive);
    const tabs = [
      { id: 'gui', btn: el.tabBtnGui, panel: el.panelGui },
      { id: 'allsky', btn: el.tabBtnAllSky, panel: el.panelAllSky },
      { id: 'analysis', btn: el.tabBtnAnalysis, panel: el.panelAnalysis },
      { id: 'lessons', btn: el.tabBtnLessons, panel: el.panelLessons },
      { id: 'practice', btn: el.tabBtnPractice, panel: el.panelPractice }
    ];
    tabs.forEach((t) => {
      const active = t.id === which;
      t.btn.setAttribute('aria-selected', String(active));
      t.panel.classList.toggle('active', active);
    });
    pauseIfStaticOrAnalysis();
    const allowAnim = (isImmersive && !isPhActive) || (which === 'analysis' && state.simSpeed === 'sidereal_day');
    if (!allowAnim) {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      lastAnimTs = 0;
    } else if (state.isPlaying && !document.hidden && !animFrameId) {
      lastAnimTs = 0;
      lastAnimHudTs = 0;
      animFrameId = requestAnimationFrame(stepTimeAnimation);
    }
    syncContextualControls();
    lastDomHudTs = 0;
    requestAnimationFrame(() => renderOutputs());
  }

  el.tabBtnGui.addEventListener('click', () => switchTab('gui'));
  el.tabBtnAllSky.addEventListener('click', () => switchTab('allsky'));
  el.tabBtnAnalysis.addEventListener('click', () => switchTab('analysis'));
  el.tabBtnLessons.addEventListener('click', () => switchTab('lessons'));
  el.tabBtnPractice.addEventListener('click', () => switchTab('practice'));

  // WAI-ARIA roving keyboard navigation for main tabs
  const mainTabList = [
    { id: 'gui', btn: el.tabBtnGui },
    { id: 'allsky', btn: el.tabBtnAllSky },
    { id: 'analysis', btn: el.tabBtnAnalysis },
    { id: 'lessons', btn: el.tabBtnLessons },
    { id: 'practice', btn: el.tabBtnPractice }
  ];
  mainTabList.forEach((entry, idx) => {
    entry.btn.addEventListener('keydown', (e) => {
      let nextIdx = -1;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % mainTabList.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + mainTabList.length) % mainTabList.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = mainTabList.length - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        switchTab(mainTabList[nextIdx].id);
        mainTabList[nextIdx].btn.focus();
      }
    });
  });

  let toastTimer = null;
  function showToast(msg) {
    if (!el.appToast) return;
    el.appToast.textContent = msg;
    el.appToast.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.appToast.classList.remove('show');
    }, 2400);
  }

  if (el.shareLinkBtn) {
    el.shareLinkBtn.addEventListener('click', () => {
      const qs = serializeSkyParams(state);
      const baseHref = window.location.href.split('#')[0].split('?')[0];
      const fullUrl = baseHref + qs;
      try {
        if (window.location.protocol !== 'file:') {
          window.history.replaceState(null, '', qs);
        }
      } catch (_err) {}
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(fullUrl).then(() => {
          showToast('คัดลอกลิงก์พิกัดปัจจุบันแล้ว');
        }).catch(() => {
          showToast('อัปเดตลิงก์พิกัดบนแถบ URL แล้ว');
        });
      } else {
        const ta = document.createElement('textarea');
        ta.value = fullUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          showToast('คัดลอกลิงก์พิกัดปัจจุบันแล้ว');
        } catch (_err) {
          showToast('อัปเดตลิงก์พิกัดบนแถบ URL แล้ว');
        }
        document.body.removeChild(ta);
      }
    });
  }

  // ==========================================================
  // Conversion Direction Toggle (Eq->Horiz vs Reverse Horiz->Eq)
  // ==========================================================
  function setConversionDirection(dir, opts = {}) {
    state.convDir = dir === 'horiz2eq' ? 'horiz2eq' : 'eq2horiz';
    const isRev = state.convDir === 'horiz2eq';
    el.dirEqToHorizBtn.classList.toggle('active', !isRev);
    el.dirHorizToEqBtn.classList.toggle('active', isRev);
    el.eqForwardInputs.classList.toggle('hidden', isRev);
    el.horizReverseInputs.classList.toggle('hidden', !isRev);
    el.eqFormatSwitch.classList.toggle('hidden', isRev);
    el.card1TitleText.innerHTML = isRev
      ? '<span class="dot-indicator" style="background: var(--accent-amber);"></span> 1. พิกัดขอบฟ้า (Horizontal → Eq)'
      : '<span class="dot-indicator" style="background: var(--accent-cyan);"></span> 1. พิกัดศูนย์สูตรฟ้า (Equatorial)';

    if (isRev) {
      if (!opts.preserveAz) state.revAzDeg = mod360(state.azDeg);
      if (!opts.preserveAlt) state.revAltDeg = clamp(state.altDeg, -90, 90);
      el.revAzInput.value = state.revAzDeg.toFixed(2);
      el.revAzSlider.value = state.revAzDeg.toFixed(1);
      el.revAltInput.value = state.revAltDeg.toFixed(2);
      el.revAltSlider.value = state.revAltDeg.toFixed(1);
    } else {
      syncEqInputsFromState('dirSwitch');
    }
    syncContextualControls();
    renderOutputs();
  }

  el.dirEqToHorizBtn.addEventListener('click', () => setConversionDirection('eq2horiz'));
  el.dirHorizToEqBtn.addEventListener('click', () => setConversionDirection('horiz2eq'));

  el.revAzInput.addEventListener('input', () => {
    state.targetHidden = false;
    state.revAzDeg = mod360(parseFloat(el.revAzInput.value) || 0);
    el.revAzSlider.value = state.revAzDeg.toFixed(1);
    renderOutputs();
    aimInsideCameraToTarget();
    requestSphereRedraw();
  });
  el.revAzSlider.addEventListener('input', () => {
    state.targetHidden = false;
    state.revAzDeg = mod360(parseFloat(el.revAzSlider.value) || 0);
    el.revAzInput.value = state.revAzDeg.toFixed(2);
    renderOutputs();
    aimInsideCameraToTarget();
    requestSphereRedraw();
  });
  el.revAltInput.addEventListener('input', () => {
    state.targetHidden = false;
    state.revAltDeg = clamp(parseFloat(el.revAltInput.value) || 0, -90, 90);
    el.revAltSlider.value = state.revAltDeg.toFixed(1);
    renderOutputs();
    aimInsideCameraToTarget();
    requestSphereRedraw();
  });
  el.revAltSlider.addEventListener('input', () => {
    state.targetHidden = false;
    state.revAltDeg = clamp(parseFloat(el.revAltSlider.value) || 0, -90, 90);
    el.revAltInput.value = state.revAltDeg.toFixed(2);
    renderOutputs();
    aimInsideCameraToTarget();
    requestSphereRedraw();
  });

  // ==========================================================
  // Target Catalog (Sun, Moon, 5 Planets, Stars & Custom)
  // ==========================================================
  function persistCustomStars() {
    try { localStorage.setItem(STORAGE_KEY_STARS, JSON.stringify(customStars)); } catch (_e) {}
  }

  function populateStarSelect() {
    el.starPresetSelect.innerHTML = '';

    const customOpt = document.createElement('option');
    customOpt.value = 'manual';
    customOpt.textContent = '— กำหนดพิกัดเอง (Custom RA / Dec) —';
    el.starPresetSelect.appendChild(customOpt);

    const solarGroup = document.createElement('optgroup');
    solarGroup.label = 'ระบบสุริยะ (พิกัดเปลี่ยนตามวัน-เวลา)';
    const sunOpt = document.createElement('option');
    sunOpt.value = 'sun';
    sunOpt.textContent = 'ดวงอาทิตย์ (Sun)';
    const moonOpt = document.createElement('option');
    moonOpt.value = 'moon';
    moonOpt.textContent = 'ดวงจันทร์ (Moon)';
    solarGroup.append(sunOpt, moonOpt);

    PLANET_CATALOG.forEach((p) => {
      const pOpt = document.createElement('option');
      pOpt.value = p.id;
      pOpt.textContent = `${p.sym} ${p.name}`;
      solarGroup.appendChild(pOpt);
    });
    el.starPresetSelect.appendChild(solarGroup);

    if (customStars.length > 0) {
      const userGroup = document.createElement('optgroup');
      userGroup.label = 'ดาวฤกษ์ที่คุณบันทึกเพิ่ม';
      customStars.forEach((s) => {
        const opt = document.createElement('option');
        opt.value = s.id;
        opt.textContent = `★ ${s.name}`;
        userGroup.appendChild(opt);
      });
      el.starPresetSelect.appendChild(userGroup);
    }

    const builtinGroup = document.createElement('optgroup');
    builtinGroup.label = 'ดาวฤกษ์สว่างมาตรฐาน (J2000)';
    BUILTIN_STARS.forEach((s) => {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.name;
      builtinGroup.appendChild(opt);
    });
    el.starPresetSelect.appendChild(builtinGroup);

    el.starPresetSelect.value = state.selectedStarId;
    updateStarMetaUI();
    populateSepSelects();
  }

  function populateSepSelects() {
    const items = [
      { id: 'sun', label: 'ดวงอาทิตย์ (Sun)' },
      { id: 'moon', label: 'ดวงจันทร์ (Moon)' },
      ...PLANET_CATALOG.map((p) => ({ id: p.id, label: `${p.sym} ${p.name}` })),
      ...BUILTIN_STARS.map((s) => ({ id: s.id, label: s.name })),
      ...customStars.map((s) => ({ id: s.id, label: `★ ${s.name}` }))
    ];
    [el.sepObjASelect, el.sepObjBSelect].forEach((sel, idx) => {
      sel.innerHTML = '';
      items.forEach((it) => {
        const opt = document.createElement('option');
        opt.value = it.id;
        opt.textContent = it.label;
        sel.appendChild(opt);
      });
      sel.value = idx === 0 ? state.sepObjA : state.sepObjB;
      if (!sel.value && items.length > 0) sel.value = items[0].id;
    });
  }

  function updateStarMetaUI() {
    if (state.selectedStarId === 'sun') {
      el.starMetaHint.textContent = 'พิกัดดวงอาทิตย์ตามวัน-เวลา';
      el.deleteCustomStarBtn.classList.add('hidden');
      return;
    }
    if (state.selectedStarId === 'moon') {
      el.starMetaHint.textContent = 'พิกัดดวงจันทร์ตามวัน-เวลา';
      el.deleteCustomStarBtn.classList.add('hidden');
      return;
    }
    const foundPl = PLANET_CATALOG.find((p) => p.id === state.selectedStarId);
    if (foundPl) {
      el.starMetaHint.textContent = 'ดาวเคราะห์ • วงโคจรเคปเลอร์ JPL';
      el.deleteCustomStarBtn.classList.add('hidden');
      return;
    }
    const allStars = [...BUILTIN_STARS, ...customStars];
    const found = allStars.find((s) => s.id === state.selectedStarId);
    if (found) {
      el.starMetaHint.textContent = found.meta || 'ดาวที่เพิ่มเอง';
      const isUserStar = customStars.some((s) => s.id === found.id);
      el.deleteCustomStarBtn.classList.toggle('hidden', !isUserStar);
    } else {
      el.starMetaHint.textContent = 'กำหนดค่าเอง';
      el.deleteCustomStarBtn.classList.add('hidden');
    }
  }

  function markManualCoordinates() {
    state.targetHidden = false;
    state.customInspectVmag = null;
    state.customTargetLabel = '';
    state.highlightedConstName = '';
    if (state.selectedStarId !== 'manual') {
      state.selectedStarId = 'manual';
      el.starPresetSelect.value = 'manual';
      updateStarMetaUI();
      syncContextualControls();
    }
  }

  el.starPresetSelect.addEventListener('change', () => {
    const chosenId = el.starPresetSelect.value;
    state.targetHidden = false;
    state.customInspectVmag = null;
    state.selectedStarId = chosenId;
    state.customTargetLabel = '';
    state.highlightedConstName = '';
    const found = [...BUILTIN_STARS, ...customStars].find((s) => s.id === chosenId);
    if (found) {
      state.raDeg = mod360(found.raDeg);
      state.decDeg = clamp(found.decDeg, -90, 90);
      syncEqInputsFromState('starPreset');
    }
    updateStarMetaUI();
    syncContextualControls();
    renderOutputs();
    aimInsideCameraToTarget();
    requestSphereRedraw();
  });

  el.selectMoonTargetBtn.addEventListener('click', () => {
    state.targetHidden = false;
    state.customInspectVmag = null;
    state.selectedStarId = 'moon';
    el.starPresetSelect.value = 'moon';
    updateStarMetaUI();
    renderOutputs();
  });

  el.toggleAddStarBtn.addEventListener('click', () => {
    const willOpen = el.addStarPanel.classList.contains('hidden');
    el.addStarPanel.classList.toggle('hidden', !willOpen);
    el.addStarError.classList.add('hidden');
    if (willOpen) el.customStarName.focus();
  });

  function saveNewCustomStar() {
    const name = el.customStarName.value.trim();
    if (!name) {
      el.addStarError.classList.remove('hidden');
      el.customStarName.focus();
      return;
    }
    el.addStarError.classList.add('hidden');
    const newId = `user_star_${Date.now()}`;
    customStars.push({
      id: newId,
      name,
      meta: `บันทึกเอง (${formatHms(state.raDeg)})`,
      raDeg: mod360(state.raDeg),
      decDeg: clamp(state.decDeg, -90, 90)
    });
    persistCustomStars();
    state.selectedStarId = newId;
    populateStarSelect();
    el.customStarName.value = '';
    el.addStarPanel.classList.add('hidden');
    renderOutputs();
  }

  el.saveCustomStarBtn.addEventListener('click', saveNewCustomStar);
  el.customStarName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveNewCustomStar();
    }
  });

  el.deleteCustomStarBtn.addEventListener('click', () => {
    customStars = customStars.filter((s) => s.id !== state.selectedStarId);
    persistCustomStars();
    state.selectedStarId = 'manual';
    populateStarSelect();
    renderOutputs();
  });

  // Equatorial Format & RA/Dec Handlers
  function setEqFormat(fmt) {
    state.inputFormat = fmt;
    const isHms = fmt === 'hms';
    el.modeHmsBtn.classList.toggle('active', isHms);
    el.modeDecBtn.classList.toggle('active', !isHms);
    el.raHmsGroup.classList.toggle('hidden', !isHms);
    el.raDegGroup.classList.toggle('hidden', isHms);
    el.decDmsGroup.classList.toggle('hidden', !isHms);
    el.decDegGroup.classList.toggle('hidden', isHms);
    syncEqInputsFromState('modeSwitch');
  }
  el.modeHmsBtn.addEventListener('click', () => setEqFormat('hms'));
  el.modeDecBtn.addEventListener('click', () => setEqFormat('dec'));

  function onRaHmsChange() {
    const h = clamp(parseFloat(el.raH.value) || 0, 0, 23);
    const m = clamp(parseFloat(el.raM.value) || 0, 0, 59);
    const s = clamp(parseFloat(el.raS.value) || 0, 0, 59.999);
    state.raDeg = mod360((h + m / 60 + s / 3600) * 15);
    markManualCoordinates();
    syncEqInputsFromState('raHms');
    renderOutputs();
  }
  [el.raH, el.raM, el.raS].forEach((inp) => inp.addEventListener('input', onRaHmsChange));

  el.raDegInput.addEventListener('input', () => {
    state.raDeg = mod360(parseFloat(el.raDegInput.value) || 0);
    markManualCoordinates();
    syncEqInputsFromState('raDegInput');
    renderOutputs();
  });

  el.raSlider.addEventListener('input', () => {
    state.raDeg = mod360(parseFloat(el.raSlider.value) || 0);
    markManualCoordinates();
    syncEqInputsFromState('raSlider');
    renderOutputs();
  });

  function onDecDmsChange() {
    const sign = parseFloat(el.decSign.value) < 0 ? -1 : 1;
    const d = clamp(parseFloat(el.decD.value) || 0, 0, 90);
    const m = d === 90 ? 0 : clamp(parseFloat(el.decM.value) || 0, 0, 59);
    const s = d === 90 ? 0 : clamp(parseFloat(el.decS.value) || 0, 0, 59.999);
    state.decDeg = clamp(sign * (d + m / 60 + s / 3600), -90, 90);
    markManualCoordinates();
    syncEqInputsFromState('decDms');
    renderOutputs();
  }
  [el.decSign, el.decD, el.decM, el.decS].forEach((inp) => inp.addEventListener('input', onDecDmsChange));

  el.decDegInput.addEventListener('input', () => {
    state.decDeg = clamp(parseFloat(el.decDegInput.value) || 0, -90, 90);
    markManualCoordinates();
    syncEqInputsFromState('decDegInput');
    renderOutputs();
  });

  el.decSlider.addEventListener('input', () => {
    state.decDeg = clamp(parseFloat(el.decSlider.value) || 0, -90, 90);
    markManualCoordinates();
    syncEqInputsFromState('decSlider');
    renderOutputs();
  });

  // ==========================================================
  // Location Presets, GPS & Lat/Lon Handlers
  // ==========================================================
  el.locationPresetSelect.addEventListener('change', () => {
    const locId = el.locationPresetSelect.value;
    state.locationId = locId;
    const preset = LOCATION_PRESETS[locId];
    if (preset) {
      state.latDeg = preset.lat;
      state.lonDeg = preset.lon;
      state.tzOffset = preset.tz;
      el.latInput.value = preset.lat.toFixed(4);
      el.latSlider.value = preset.lat;
      el.lonInput.value = preset.lon.toFixed(4);
      el.lonSlider.value = preset.lon;
      el.tzOffset.value = preset.tz;
      el.gpsStatusHint.textContent = preset.label;
      syncContextualControls();
      renderOutputs();
    }
  });

  el.gpsBtn.addEventListener('click', () => {
    if (!navigator.geolocation) {
      el.gpsStatusHint.textContent = 'เบราว์เซอร์ไม่รองรับ GPS';
      return;
    }
    el.gpsStatusHint.textContent = 'กำลังดึงพิกัด...';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.latDeg = clamp(pos.coords.latitude, -90, 90);
        state.lonDeg = clamp(pos.coords.longitude, -180, 180);
        el.latInput.value = state.latDeg.toFixed(4);
        el.latSlider.value = state.latDeg;
        el.lonInput.value = state.lonDeg.toFixed(4);
        el.lonSlider.value = state.lonDeg;
        el.locationPresetSelect.value = 'custom';
        el.gpsStatusHint.textContent = 'พิกัด GPS ปัจจุบัน ✓';
        renderOutputs();
      },
      () => {
        el.gpsStatusHint.textContent = 'ไม่อนุญาต GPS ในกรอบพรีวิว';
      },
      { timeout: 6000 }
    );
  });

  function markCustomLocation() {
    el.locationPresetSelect.value = 'custom';
    el.gpsStatusHint.textContent = 'กำหนดเอง';
  }

  el.latInput.addEventListener('input', () => {
    state.latDeg = clamp(parseFloat(el.latInput.value) || 0, -90, 90);
    el.latSlider.value = state.latDeg;
    markCustomLocation();
    renderOutputs();
  });
  el.latSlider.addEventListener('input', () => {
    state.latDeg = clamp(parseFloat(el.latSlider.value) || 0, -90, 90);
    el.latInput.value = state.latDeg.toFixed(4);
    markCustomLocation();
    renderOutputs();
  });

  el.lonInput.addEventListener('input', () => {
    state.lonDeg = clamp(parseFloat(el.lonInput.value) || 0, -180, 180);
    el.lonSlider.value = state.lonDeg;
    markCustomLocation();
    syncContextualControls();
    renderOutputs();
  });
  el.lonSlider.addEventListener('input', () => {
    state.lonDeg = clamp(parseFloat(el.lonSlider.value) || 0, -180, 180);
    el.lonInput.value = state.lonDeg.toFixed(4);
    markCustomLocation();
    syncContextualControls();
    renderOutputs();
  });

  // ==========================================================
  // Time, Speed, Analemma Step & Refraction Controls
  // ==========================================================
  function setTimeMode(mode) {
    state.timeMode = mode;
    const isClock = mode === 'clock';
    el.timeModeClockBtn.classList.toggle('active', isClock);
    el.timeModeLstBtn.classList.toggle('active', !isClock);
    el.clockTimeGroup.classList.toggle('hidden', !isClock);
    el.directLstGroup.classList.toggle('hidden', isClock);
    syncContextualControls();
    renderOutputs();
  }
  el.timeModeClockBtn.addEventListener('click', () => setTimeMode('clock'));
  el.timeModeLstBtn.addEventListener('click', () => setTimeMode('lst'));

  function setClockToNow() {
    const nowUtcMs = Date.now();
    const localAtTzMs = nowUtcMs + state.tzOffset * 3600 * 1000;
    const dAtTz = new Date(localAtTzMs);

    const yyyy = dAtTz.getUTCFullYear();
    const mm = String(dAtTz.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dAtTz.getUTCDate()).padStart(2, '0');
    state.dateStr = `${yyyy}-${mm}-${dd}`;
    el.obsDate.value = state.dateStr;

    const hh = String(dAtTz.getUTCHours()).padStart(2, '0');
    const min = String(dAtTz.getUTCMinutes()).padStart(2, '0');
    const sec = String(dAtTz.getUTCSeconds()).padStart(2, '0');
    state.timeStr = `${hh}:${min}:${sec}`;
    el.obsTime.value = state.timeStr;

    const totalMin = dAtTz.getUTCHours() * 60 + dAtTz.getUTCMinutes();
    el.dayMinutesSlider.value = totalMin;
    el.dayMinutesHint.textContent = `${hh}:${min} น.`;
  }

  el.obsDate.addEventListener('input', () => {
    state.dateStr = el.obsDate.value;
    state.subSecMs = 0;
    renderOutputs();
  });

  el.obsTime.addEventListener('input', () => {
    state.timeStr = el.obsTime.value.length === 5 ? `${el.obsTime.value}:00` : el.obsTime.value;
    state.subSecMs = 0;
    const parts = state.timeStr.split(':').map(Number);
    const mins = (parts[0] || 0) * 60 + (parts[1] || 0);
    el.dayMinutesSlider.value = mins;
    el.dayMinutesHint.textContent = `${pad2(parts[0] || 0)}:${pad2(parts[1] || 0)} น.`;
    renderOutputs();
  });

  el.tzOffset.addEventListener('input', () => {
    state.tzOffset = clamp(parseFloat(el.tzOffset.value) || 0, -12, 14);
    syncContextualControls();
    renderOutputs();
  });

  el.dayMinutesSlider.addEventListener('input', () => {
    const mins = parseInt(el.dayMinutesSlider.value, 10) || 0;
    const hh = Math.floor(mins / 60);
    const mm = mins % 60;
    state.timeStr = `${pad2(hh)}:${pad2(mm)}:00`;
    state.subSecMs = 0;
    el.obsTime.value = state.timeStr;
    el.dayMinutesHint.textContent = `${pad2(hh)}:${pad2(mm)} น.`;
    renderOutputs();
  });

  el.nowBtn.addEventListener('click', () => {
    state.subSecMs = 0;
    setClockToNow();
    renderOutputs();
  });

  el.simSpeedSelect.addEventListener('change', () => {
    state.simSpeed = el.simSpeedSelect.value;
    if (state.simSpeed === 'sidereal_day') {
      state.showAnalemma = true;
      el.chkShowAnalemma.checked = true;
      renderOutputs();
    }
    syncContextualControls();
    syncPlayButtonsUI();
  });

  el.setNoonAnalemmaBtn.addEventListener('click', () => {
    setTimeMode('clock');
    state.timeStr = '12:00:00';
    state.subSecMs = 0;
    el.obsTime.value = '12:00:00';
    el.dayMinutesSlider.value = 720;
    el.dayMinutesHint.textContent = '12:00 น.';
    renderOutputs();
  });

  el.playAnalemmaBtn.addEventListener('click', () => {
    setTimeMode('clock');
    const wasAlreadyDayStepPlaying = state.isPlaying && state.simSpeed === 'sidereal_day';
    state.simSpeed = 'sidereal_day';
    state.timeDirection = 1;
    state.timeRateMult = 1;
    el.simSpeedSelect.value = 'sidereal_day';
    state.showAnalemma = true;
    el.chkShowAnalemma.checked = true;
    if (wasAlreadyDayStepPlaying) {
      togglePlayTime();
    } else if (!state.isPlaying) {
      togglePlayTime();
    } else {
      syncPlayButtonsUI();
      renderOutputs();
    }
  });

  el.lstDirectDeg.addEventListener('input', () => {
    state.directLstDeg = mod360(parseFloat(el.lstDirectDeg.value) || 0);
    el.lstDirectSlider.value = state.directLstDeg.toFixed(1);
    renderOutputs();
  });

  el.lstDirectSlider.addEventListener('input', () => {
    state.directLstDeg = mod360(parseFloat(el.lstDirectSlider.value) || 0);
    el.lstDirectDeg.value = state.directLstDeg.toFixed(2);
    renderOutputs();
  });

  // Atmospheric Refraction & Axial Precession Sync
  function setRefraction(enabled) {
    state.useRefraction = Boolean(enabled);
    el.chkRefraction.checked = state.useRefraction;
    el.chkRefractionTab2.checked = state.useRefraction;
    renderOutputs();
  }
  el.chkRefraction.addEventListener('change', () => setRefraction(el.chkRefraction.checked));
  el.chkRefractionTab2.addEventListener('change', () => setRefraction(el.chkRefractionTab2.checked));

  el.chkPrecession.addEventListener('change', () => {
    state.usePrecession = Boolean(el.chkPrecession.checked);
    renderOutputs();
  });

  // Play / Pause Animation Loop
  let animFrameId = null;
  let lastAnimTs = 0;
  let lastAnimHudTs = 0;

  const SVG_ICON_PLAY = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>';
  const SVG_ICON_PAUSE = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>';

  const TIME_RATE_STEPS = [1, 2, 4, 8];

  function syncPlayButtonsUI() {
    const iconSvg = state.isPlaying ? SVG_ICON_PAUSE : SVG_ICON_PLAY;
    const a11yTitle = state.isPlaying ? 'หยุดเวลา' : 'เดินเวลา';
    [el.playTimeBtn, el.playLstBtn, el.spherePlayBtn, el.allSkyPlayBtn, el.mobilePlayBtn].forEach((btn) => {
      if (!btn) return;
      btn.innerHTML = iconSvg;
      btn.setAttribute('data-tooltip', a11yTitle);
      btn.removeAttribute('title');
      btn.setAttribute('aria-label', a11yTitle);
      btn.setAttribute('aria-pressed', String(state.isPlaying));
      btn.classList.toggle('btn-play-active', state.isPlaying);
    });

    const isRev = state.timeDirection < 0;
    const isRevActive = state.isPlaying && isRev;
    const isFwdActive = state.isPlaying && !isRev && state.timeRateMult > 1;
    [el.sphereRewindBtn, el.allSkyRewindBtn].forEach((btn) => {
      if (!btn) return;
      btn.setAttribute('aria-pressed', String(isRevActive));
      btn.classList.toggle('btn-play-active', isRevActive);
    });
    [el.sphereForwardBtn, el.allSkyForwardBtn].forEach((btn) => {
      if (!btn) return;
      btn.setAttribute('aria-pressed', String(isFwdActive));
      btn.classList.toggle('btn-play-active', isFwdActive);
    });

    const rateText = `${isRev ? '−' : ''}${state.timeRateMult}×`;
    [el.sphereTimeRateBadge, el.allSkyTimeRateBadge].forEach((badge) => {
      if (!badge) return;
      badge.textContent = rateText;
      badge.classList.toggle('is-reverse', isRev);
      badge.classList.toggle('is-fast', !isRev && state.timeRateMult > 1);
    });

    if (state.isPlaying && state.simSpeed === 'sidereal_day') {
      el.playAnalemmaBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg><span>หยุดเดินข้ามวัน</span>';
    } else {
      el.playAnalemmaBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg><span>เดินเวลาทีละ 1 วัน</span>';
    }
    el.playAnalemmaBtn.classList.toggle('btn-play-active', state.isPlaying && state.simSpeed === 'sidereal_day');
  }

  function stepTimeAnimation(nowTs) {
    if (!state.isPlaying) {
      animFrameId = null;
      return;
    }
    if (lastAnimTs && (nowTs - lastAnimTs) < 15.5) {
      animFrameId = requestAnimationFrame(stepTimeAnimation);
      return;
    }
    if (!lastAnimTs) lastAnimTs = nowTs;
    const dtSec = Math.min(Math.max((nowTs - lastAnimTs) / 1000, 0), 0.1);
    lastAnimTs = nowTs;
    const shouldSyncAnimInputs = lastAnimHudTs === 0 || (nowTs - lastAnimHudTs >= 80);
    if (shouldSyncAnimInputs) lastAnimHudTs = nowTs;
    const rateMult = (state.timeRateMult || 1) * (state.timeDirection >= 0 ? 1 : -1);

    if (state.timeMode === 'clock') {
      const partsDate = (state.dateStr || '2025-01-15').split('-').map(Number);
      const partsTime = (state.timeStr || '21:00:00').split(':').map(Number);

      if (state.simSpeed === 'sidereal_day') {
        // Step whole days at the exact same clock time (24 days per real second * rateMult)
        state.dayStepAccum += dtSec * 24 * rateMult;
        const wholeDays = state.dayStepAccum >= 0 ? Math.floor(state.dayStepAccum) : Math.ceil(state.dayStepAccum);
        if (Math.abs(wholeDays) >= 1) {
          state.dayStepAccum -= wholeDays;
          const baseDateMs = utcMsFromParts(partsDate[0] || 2025, (partsDate[1] || 1) - 1, (partsDate[2] || 15) + wholeDays);
          const dObj = new Date(baseDateMs);
          const nextDateStr = `${dObj.getUTCFullYear()}-${pad2(dObj.getUTCMonth() + 1)}-${pad2(dObj.getUTCDate())}`;
          state.dateStr = nextDateStr;
        }
        if (shouldSyncAnimInputs && document.activeElement !== el.obsDate && el.obsDate.value !== state.dateStr) {
          el.obsDate.value = state.dateStr;
        }
      } else {
        const simRateMs = state.simSpeed === 'fast' ? (120 * 60 * 1000) : (18 * 60 * 1000);
        const currentLocalMs = utcMsFromParts(
          partsDate[0] || 2025,
          (partsDate[1] || 1) - 1,
          partsDate[2] || 15,
          partsTime[0] || 0,
          partsTime[1] || 0,
          partsTime[2] || 0
        ) + (state.subSecMs || 0);

        const nextLocalMs = currentLocalMs + dtSec * simRateMs * rateMult;
        const dObj = new Date(nextLocalMs);
        const yyyy = dObj.getUTCFullYear();
        const mo = pad2(dObj.getUTCMonth() + 1);
        const dd = pad2(dObj.getUTCDate());
        const hh = pad2(dObj.getUTCHours());
        const mi = pad2(dObj.getUTCMinutes());
        const ss = pad2(dObj.getUTCSeconds());
        state.subSecMs = dObj.getUTCMilliseconds();

        const nextDateStr = `${yyyy}-${mo}-${dd}`;
        if (state.dateStr !== nextDateStr) {
          state.dateStr = nextDateStr;
        }
        if (shouldSyncAnimInputs && document.activeElement !== el.obsDate && el.obsDate.value !== state.dateStr) {
          el.obsDate.value = state.dateStr;
        }

        const nextTimeStr = `${hh}:${mi}:${ss}`;
        if (state.timeStr !== nextTimeStr) {
          state.timeStr = nextTimeStr;
        }
        if (shouldSyncAnimInputs) {
          if (document.activeElement !== el.obsTime && el.obsTime.value !== state.timeStr) {
            el.obsTime.value = state.timeStr;
          }
          const mins = dObj.getUTCHours() * 60 + dObj.getUTCMinutes();
          el.dayMinutesSlider.value = mins;
          el.dayMinutesHint.textContent = `${hh}:${mi} น.`;
        }
      }
    } else {
      const degPerSec = state.simSpeed === 'fast' ? 30.0 : 4.5123;
      state.directLstDeg = mod360(state.directLstDeg + dtSec * degPerSec * rateMult);
      if (shouldSyncAnimInputs) {
        if (document.activeElement !== el.lstDirectDeg) el.lstDirectDeg.value = state.directLstDeg.toFixed(2);
        el.lstDirectSlider.value = state.directLstDeg.toFixed(1);
      }
    }

    renderOutputs();
    animFrameId = requestAnimationFrame(stepTimeAnimation);
  }

  function startPlaybackIfNeeded() {
    if (!state.isPlaying) {
      state.isPlaying = true;
      lastAnimTs = 0;
      lastAnimHudTs = 0;
      if (!document.hidden && !animFrameId) animFrameId = requestAnimationFrame(stepTimeAnimation);
    }
  }

  function stepTimeDirectionRate(targetDir) {
    const idx = TIME_RATE_STEPS.indexOf(state.timeRateMult);
    const curIdx = idx >= 0 ? idx : 0;
    if (!state.isPlaying) {
      state.timeDirection = targetDir;
      state.timeRateMult = 2;
      startPlaybackIfNeeded();
    } else if (state.timeDirection === targetDir) {
      state.timeRateMult = TIME_RATE_STEPS[Math.min(curIdx + 1, TIME_RATE_STEPS.length - 1)];
    } else if (curIdx > 0) {
      state.timeRateMult = TIME_RATE_STEPS[curIdx - 1];
    } else {
      state.timeDirection = targetDir;
      state.timeRateMult = 1;
    }
    syncPlayButtonsUI();
  }

  function resetTimeRate() {
    state.timeDirection = 1;
    state.timeRateMult = 1;
    syncPlayButtonsUI();
  }

  function togglePlayTime() {
    const isStatic = state.activeTab === 'lessons'
      || state.activeTab === 'practice'
      || (state.activeTab === 'allsky' && state.allSkySubMode === 'polarishunt');
    if (isStatic) {
      state.isPlaying = false;
      if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; }
      syncPlayButtonsUI();
      return;
    }
    state.isPlaying = !state.isPlaying;
    syncPlayButtonsUI();
    if (state.isPlaying) {
      lastAnimTs = 0;
      lastAnimHudTs = 0;
      if (!document.hidden && !animFrameId) {
        animFrameId = requestAnimationFrame(stepTimeAnimation);
      }
    } else {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      lastAnimTs = 0;
      lastAnimHudTs = 0;
      lastDomHudTs = 0;
      renderOutputs();
    }
  }

  el.playTimeBtn.addEventListener('click', togglePlayTime);
  el.playLstBtn.addEventListener('click', togglePlayTime);
  el.spherePlayBtn.addEventListener('click', togglePlayTime);
  el.allSkyPlayBtn.addEventListener('click', togglePlayTime);
  el.mobilePlayBtn.addEventListener('click', togglePlayTime);
  if (el.sphereRewindBtn) el.sphereRewindBtn.addEventListener('click', () => stepTimeDirectionRate(-1));
  if (el.allSkyRewindBtn) el.allSkyRewindBtn.addEventListener('click', () => stepTimeDirectionRate(-1));
  if (el.sphereForwardBtn) el.sphereForwardBtn.addEventListener('click', () => stepTimeDirectionRate(1));
  if (el.allSkyForwardBtn) el.allSkyForwardBtn.addEventListener('click', () => stepTimeDirectionRate(1));
  if (el.sphereTimeRateBadge) el.sphereTimeRateBadge.addEventListener('click', resetTimeRate);
  if (el.allSkyTimeRateBadge) el.allSkyTimeRateBadge.addEventListener('click', resetTimeRate);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (animFrameId) {
        cancelAnimationFrame(animFrameId);
        animFrameId = null;
      }
      lastAnimTs = 0;
    } else if (state.isPlaying && !animFrameId && (state.activeTab === 'gui' || state.activeTab === 'allsky' || (state.activeTab === 'analysis' && state.simSpeed === 'sidereal_day'))) {
      lastAnimTs = 0;
      lastAnimHudTs = 0;
      animFrameId = requestAnimationFrame(stepTimeAnimation);
    }
  });

  function syncQuickLayerChips() {
    document.querySelectorAll('.sph-quick-chip[data-layer-key]').forEach((chip) => {
      const key = chip.getAttribute('data-layer-key');
      if (!key) return;
      const active = key === 'showHorizonDisc' ? state.showHorizonDisc !== false : Boolean(state[key]);
      chip.classList.toggle('active', active);
      chip.setAttribute('aria-pressed', String(active));
    });
  }

  function updateLayerCountBadges() {
    if (el.sphereLayersBadge) {
      const sphereCount = [
        state.showHorizonDisc !== false,
        state.showCE,
        state.showPoleAxis,
        state.showMeridianZenith,
        state.showSunMoon,
        !state.targetHidden,
        state.showHorizArcs,
        state.showEqArcs,
        state.showDiurnal,
        state.showEcliptic,
        state.showSphTriangle,
        state.showPlanets,
        state.showAllStars,
        state.showVisZones,
        state.showGalactic,
        state.showAnalemma
      ].filter(Boolean).length;
      el.sphereLayersBadge.textContent = String(sphereCount);
    }
    syncQuickLayerChips();
    if (el.allSkyLayersBadge) {
      const skyCount = [
        state.skyShowConstLines,
        state.skyShowConstNames,
        state.skyShowStarNames,
        state.skyShowGrid,
        state.skyShowMeridian,
        state.skyShowCardinals,
        state.skyShowEq,
        state.skyShowEcl,
        state.skyShowSolar
      ].filter(Boolean).length;
      el.allSkyLayersBadge.textContent = String(skyCount);
    }
    if (el.sphereConstBadge) {
      const cCount = state.show3DConstellations ? state.selected3DConstellations.size : 0;
      el.sphereConstBadge.textContent = String(cCount);
    }
    if (el.sphereConstBtn) {
      el.sphereConstBtn.classList.toggle('is-active', Boolean(state.show3DConstellations && state.selected3DConstellations.size > 0));
    }
  }

  // 3D Constellations UI Controller (Master + Individual + Lines/Names/Star-Names)
  const constChipCheckboxes = new Map();

  function sync3DConstellationsUI() {
    if (el.chkShow3DConstellations) el.chkShow3DConstellations.checked = state.show3DConstellations;
    if (el.chk3DConstLines) el.chk3DConstLines.checked = state.show3DConstLines;
    if (el.chk3DConstNames) el.chk3DConstNames.checked = state.show3DConstNames;
    if (el.chk3DConstStarNames) el.chk3DConstStarNames.checked = state.show3DConstStarNames;
    constChipCheckboxes.forEach((chk, name) => {
      chk.checked = state.selected3DConstellations.has(name);
    });
    updateLayerCountBadges();
  }

  if (el.const3DList && Array.isArray(FEATURED_3D_CONSTELLATIONS)) {
    el.const3DList.replaceChildren();
    FEATURED_3D_CONSTELLATIONS.forEach((conName) => {
      const m = conName.match(/^([^(]+)\(([^)]+)\)$/);
      const engName = m ? m[1].trim() : conName;
      const thName = m ? m[2].trim() : conName;

      const label = document.createElement('label');
      label.className = 'const3d-chip';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = state.selected3DConstellations.has(conName);
      chk.addEventListener('change', () => {
        if (chk.checked) {
          state.selected3DConstellations.add(conName);
          if (!state.show3DConstellations) state.show3DConstellations = true;
        } else {
          state.selected3DConstellations.delete(conName);
          if (state.selected3DConstellations.size === 0) state.show3DConstellations = false;
        }
        sync3DConstellationsUI();
        drawCelestialSphere();
      });

      const txt = document.createElement('span');
      txt.className = 'const3d-chip-text';
      const thSpan = document.createElement('strong');
      thSpan.textContent = thName;
      const enSpan = document.createElement('small');
      enSpan.textContent = engName;
      txt.append(thSpan, ' ', enSpan);

      label.append(chk, txt);
      el.const3DList.appendChild(label);
      constChipCheckboxes.set(conName, chk);
    });
  }

  if (el.chkShow3DConstellations) {
    el.chkShow3DConstellations.addEventListener('change', () => {
      state.show3DConstellations = el.chkShow3DConstellations.checked;
      if (state.show3DConstellations && state.selected3DConstellations.size === 0) {
        (DEFAULT_3D_CONSTELLATIONS || []).forEach((n) => state.selected3DConstellations.add(n));
      }
      sync3DConstellationsUI();
      drawCelestialSphere();
    });
  }
  if (el.chk3DConstLines) {
    el.chk3DConstLines.addEventListener('change', () => {
      state.show3DConstLines = el.chk3DConstLines.checked;
      drawCelestialSphere();
    });
  }
  if (el.chk3DConstNames) {
    el.chk3DConstNames.addEventListener('change', () => {
      state.show3DConstNames = el.chk3DConstNames.checked;
      drawCelestialSphere();
    });
  }
  if (el.chk3DConstStarNames) {
    el.chk3DConstStarNames.addEventListener('change', () => {
      state.show3DConstStarNames = el.chk3DConstStarNames.checked;
      drawCelestialSphere();
    });
  }
  if (el.btn3DConstAll) {
    el.btn3DConstAll.addEventListener('click', () => {
      (FEATURED_3D_CONSTELLATIONS || []).forEach((n) => state.selected3DConstellations.add(n));
      state.show3DConstellations = true;
      sync3DConstellationsUI();
      drawCelestialSphere();
    });
  }
  if (el.btn3DConstNone) {
    el.btn3DConstNone.addEventListener('click', () => {
      state.selected3DConstellations.clear();
      state.show3DConstellations = false;
      sync3DConstellationsUI();
      drawCelestialSphere();
    });
  }

  // Quick View Presets for 3D Celestial Sphere (Declutter in 1 click)
  function applySpherePreset(presetName) {
    const presets = {
      clean: { horiz: true,  eq: false, diurnal: true,  ecl: true,  tri: false, planets: false, stars: false, ana: false, vis: false, gal: false, const3d: false },
      tri:   { horiz: false, eq: true,  diurnal: false, ecl: false, tri: true,  planets: false, stars: false, ana: false, vis: false, gal: false, const3d: false },
      solar: { horiz: false, eq: false, diurnal: false, ecl: true,  tri: false, planets: true,  stars: false, ana: false, vis: false, gal: false, const3d: false },
      all:   { horiz: false, eq: false, diurnal: false, ecl: true,  tri: false, planets: true,  stars: true,  ana: false, vis: false, gal: false, const3d: true }
    };
    const p = presets[presetName];
    if (!p) return;

    state.showHorizArcs = p.horiz;
    state.showEqArcs = p.eq;
    state.showDiurnal = p.diurnal;
    state.showEcliptic = p.ecl;
    state.showSphTriangle = p.tri;
    state.showPlanets = p.planets;
    state.showAllStars = p.stars;
    state.showAnalemma = p.ana;
    state.showVisZones = p.vis;
    state.showGalactic = p.gal;
    state.show3DConstellations = p.const3d;
    if (p.const3d && state.selected3DConstellations.size === 0) {
      (DEFAULT_3D_CONSTELLATIONS || []).forEach((n) => state.selected3DConstellations.add(n));
    }

    el.chkShowHorizArcs.checked = p.horiz;
    el.chkShowEqArcs.checked = p.eq;
    el.chkShowDiurnal.checked = p.diurnal;
    el.chkShowEcliptic.checked = p.ecl;
    el.chkShowSphTriangle.checked = p.tri;
    el.chkShowPlanets.checked = p.planets;
    el.chkShowAllStars.checked = p.stars;
    el.chkShowAnalemma.checked = p.ana;
    el.chkShowVisZones.checked = p.vis;
    el.chkShowGalactic.checked = p.gal;

    el.viewPresetCleanBtn.classList.toggle('active', presetName === 'clean');
    el.viewPresetTriBtn.classList.toggle('active', presetName === 'tri');
    el.viewPresetSolarBtn.classList.toggle('active', presetName === 'solar');
    el.viewPresetAllBtn.classList.toggle('active', presetName === 'all');

    sync3DConstellationsUI();
    renderOutputs();
  }

  function clearActivePresetHighlight() {
    [el.viewPresetCleanBtn, el.viewPresetTriBtn, el.viewPresetSolarBtn, el.viewPresetAllBtn].forEach((b) => b.classList.remove('active'));
  }

  const closePresetPopover = () => {
    try { document.getElementById('spherePresetPopover')?.hidePopover?.(); } catch {}
  };
  el.viewPresetCleanBtn.addEventListener('click', () => { applySpherePreset('clean'); closePresetPopover(); });
  el.viewPresetTriBtn.addEventListener('click', () => { applySpherePreset('tri'); closePresetPopover(); });
  el.viewPresetSolarBtn.addEventListener('click', () => { applySpherePreset('solar'); closePresetPopover(); });
  el.viewPresetAllBtn.addEventListener('click', () => { applySpherePreset('all'); closePresetPopover(); });

  const warpObserverLat = (lat) => {
    state.latDeg = clamp(lat, -90, 90);
    if (el.latInput) el.latInput.value = state.latDeg.toFixed(4);
    if (el.latSlider) el.latSlider.value = state.latDeg;
    markCustomLocation();
    renderOutputs();
    closePresetPopover();
  };
  document.getElementById('latWarpPoleBtn')?.addEventListener('click', () => warpObserverLat(90));
  document.getElementById('latWarpBkkBtn')?.addEventListener('click', () => warpObserverLat(13.7563));
  document.getElementById('latWarpEqBtn')?.addEventListener('click', () => warpObserverLat(0));

  // Inside-mode object label toggle & Pure Sky / Show All quick buttons
  const chkObjLbl = document.getElementById('chkInsideObjectLabels');
  chkObjLbl?.addEventListener('change', () => {
    state.showInsideObjectLabels = chkObjLbl.checked;
    drawCelestialSphere();
  });
  document.getElementById('btnInsidePureSky')?.addEventListener('click', () => {
    state.show3DConstLines = false;
    state.show3DConstNames = false;
    state.show3DConstStarNames = false;
    state.showInsideObjectLabels = false;
    state.showCE = false;
    state.showEcliptic = false;
    state.showMeridianZenith = false;
    ['chk3DConstLines', 'chk3DConstNames', 'chk3DConstStarNames', 'chkInsideObjectLabels', 'chkShowCE', 'chkShowEcliptic', 'chkShowMeridianZenith'].forEach((id) => {
      const cb = document.getElementById(id);
      if (cb) cb.checked = false;
    });
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  document.getElementById('btnInsideShowAllLabels')?.addEventListener('click', () => {
    state.show3DConstLines = true;
    state.show3DConstNames = true;
    state.show3DConstStarNames = true;
    state.showInsideObjectLabels = true;
    ['chk3DConstLines', 'chk3DConstNames', 'chk3DConstStarNames', 'chkInsideObjectLabels'].forEach((id) => {
      const cb = document.getElementById(id);
      if (cb) cb.checked = true;
    });
    updateLayerCountBadges();
    drawCelestialSphere();
  });

  // Live Milky Way brightness sliders (synced between #sphereConstPopover & #sphereLayersPopover)
  const mwSliders = [
    document.getElementById('milkyWayBrightnessSlider'),
    document.getElementById('milkyWayBrightnessSlider2')
  ].filter(Boolean);
  const mwVals = [
    document.getElementById('milkyWayBrightnessVal'),
    document.getElementById('milkyWayBrightnessVal2')
  ].filter(Boolean);
  const syncMilkyWayBrightness = (rawPct) => {
    const pct = clamp(Math.round(Number(rawPct) || 0), 0, 100);
    state.milkyWayBrightness = pct / 100;
    mwSliders.forEach((sl) => { sl.value = String(pct); });
    mwVals.forEach((vl) => { vl.textContent = `${pct}%`; });
    drawCelestialSphere();
  };
  mwSliders.forEach((sl) => {
    sl.addEventListener('input', () => syncMilkyWayBrightness(sl.value));
  });

  // Layer Checkboxes & Coordinate Position
  el.chkShowHorizArcs.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showHorizArcs = el.chkShowHorizArcs.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });

  // Fundamental 5 layer switches + Quick HUD Target Eye Toggle + Shape Mode (Full / Dome)
  [
    ['chkShowHorizonDisc', 'showHorizonDisc'],
    ['chkShowCE', 'showCE'],
    ['chkShowPoleAxis', 'showPoleAxis'],
    ['chkShowMeridianZenith', 'showMeridianZenith'],
    ['chkShowSunMoon', 'showSunMoon']
  ].forEach(([id, key]) => {
    const chk = document.getElementById(id);
    if (!chk) return;
    chk.checked = state[key] !== false;
    chk.addEventListener('change', () => {
      state[key] = chk.checked;
      updateLayerCountBadges();
      drawCelestialSphere();
    });
  });

  // Top Horizontal Quick Layer Filter Chips (synced bidirectionally with checkboxes & presets)
  document.querySelectorAll('.sph-quick-chip[data-layer-key]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const key = chip.getAttribute('data-layer-key');
      const chkId = chip.getAttribute('data-chk-id');
      if (!key) return;
      const nextVal = key === 'showHorizonDisc' ? !(state.showHorizonDisc !== false) : !state[key];
      state[key] = nextVal;
      const chk = chkId ? document.getElementById(chkId) : null;
      if (chk) chk.checked = nextVal;
      if (key !== 'showHorizonDisc') clearActivePresetHighlight();
      updateLayerCountBadges();
      if (key === 'showSphTriangle') {
        renderOutputs();
      } else {
        drawCelestialSphere();
      }
    });
  });

  // Dismissible first-time onboarding tip
  const sphTipEl = document.getElementById('sphFirstTimeTip');
  const sphDismissTipBtn = document.getElementById('sphDismissTipBtn');
  if (sphTipEl) {
    try {
      if (localStorage.getItem('sph_tip_dismissed_v1') === '1') {
        sphTipEl.hidden = true;
      }
    } catch { /* ignore storage errors */ }
    sphDismissTipBtn?.addEventListener('click', () => {
      sphTipEl.hidden = true;
      try { localStorage.setItem('sph_tip_dismissed_v1', '1'); } catch { /* ignore storage errors */ }
    });
  }

  const chkShowTargetEl = document.getElementById('chkShowTarget');
  if (chkShowTargetEl) {
    chkShowTargetEl.addEventListener('change', () => {
      state.targetHidden = !chkShowTargetEl.checked;
      syncTargetToggleUI();
      updateLayerCountBadges();
      renderOutputs();
    });
  }

  const hudEyeBtn = document.getElementById('sphHudTargetToggleBtn');
  if (hudEyeBtn) {
    hudEyeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.targetHidden = !state.targetHidden;
      syncTargetToggleUI();
      updateLayerCountBadges();
      renderOutputs();
    });
  }

  const shapeFullBtn = document.getElementById('shapeFullBtn');
  const shapeDomeBtn = document.getElementById('shapeDomeBtn');
  const getMinCamEl = () => (state.sphereShapeMode === 'dome' && state.sphereViewMode === 'outside') ? 0 : -1.35;

  function setSphereShapeMode(mode) {
    state.sphereShapeMode = mode === 'dome' ? 'dome' : 'full';
    const isDome = state.sphereShapeMode === 'dome';
    if (isDome && state.camEl < 0) {
      state.camEl = 0.24;
    }
    if (shapeFullBtn) {
      shapeFullBtn.classList.toggle('active', !isDome);
      shapeFullBtn.setAttribute('aria-pressed', String(!isDome));
    }
    if (shapeDomeBtn) {
      shapeDomeBtn.classList.toggle('active', isDome);
      shapeDomeBtn.setAttribute('aria-pressed', String(isDome));
    }
    drawCelestialSphere();
  }
  shapeFullBtn?.addEventListener('click', () => setSphereShapeMode('full'));
  shapeDomeBtn?.addEventListener('click', () => setSphereShapeMode('dome'));
  el.chkShowEqArcs.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showEqArcs = el.chkShowEqArcs.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowDiurnal.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showDiurnal = el.chkShowDiurnal.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowEcliptic.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showEcliptic = el.chkShowEcliptic.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowSphTriangle.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showSphTriangle = el.chkShowSphTriangle.checked;
    updateLayerCountBadges();
    renderOutputs();
  });
  el.chkShowPlanets.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showPlanets = el.chkShowPlanets.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowAllStars.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showAllStars = el.chkShowAllStars.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowAnalemma.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showAnalemma = el.chkShowAnalemma.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.coordPosSelect.addEventListener('change', () => {
    state.coordPos = el.coordPosSelect.value;
    updateCornerCoordHud();
    drawCelestialSphere();
  });

  // 2D Sky Chart Color Mode & Layer Toggles
  function setSkyColorMode(mode) {
    state.skyColorMode = mode === 'white' ? 'white' : 'dark';
    const isW = state.skyColorMode === 'white';
    el.skyModeDarkBtn.classList.toggle('active', !isW);
    el.skyModeWhiteBtn.classList.toggle('active', isW);
    el.allSkyCanvas.parentElement.classList.toggle('white-mode', isW);
    if (el.allSkyStageShell) el.allSkyStageShell.classList.toggle('white-mode', isW);
    drawAllSkyChart();
  }
  el.skyModeDarkBtn.addEventListener('click', () => setSkyColorMode('dark'));
  el.skyModeWhiteBtn.addEventListener('click', () => setSkyColorMode('white'));

  const syncAllSkyQuickChips = () => {
    const map = [
      ['skyChipLines', state.skyShowConstLines],
      ['skyChipConNames', state.skyShowConstNames],
      ['skyChipStarNames', state.skyShowStarNames],
      ['skyChipSolar', state.skyShowSolar]
    ];
    map.forEach(([id, on]) => {
      const b = document.getElementById(id);
      if (!b) return;
      b.classList.toggle('is-on', Boolean(on));
      b.setAttribute('aria-pressed', String(Boolean(on)));
    });
  };
  document.getElementById('sphHudClearTargetBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearTargetSelection();
  });
  document.getElementById('sphMobileClearTargetBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearTargetSelection();
  });
  document.getElementById('sphDetailsClearTargetBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearTargetSelection();
    try { document.getElementById('sphDetailsPopover')?.hidePopover?.(); } catch {}
  });
  document.getElementById('allSkyPlanetsPopover')?.addEventListener('toggle', (e) => {
    if (e.newState === 'open') renderPlanetCards();
  });
  document.getElementById('sphToggleHudBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = document.getElementById('panelGui');
    if (!panel) return;
    const collapsed = panel.classList.toggle('is-sph-hud-collapsed');
    const btn = e.currentTarget;
    btn.textContent = collapsed ? 'แสดงแถบ' : 'พับแถบ';
    btn.setAttribute('aria-expanded', String(!collapsed));
    requestAnimationFrame(() => drawCelestialSphere());
  });
  document.getElementById('allSkyClearTargetBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    clearTargetSelection();
  });
  document.getElementById('allSkyToggleHudBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const panel = document.getElementById('panelAllSky');
    if (!panel) return;
    const collapsed = panel.classList.toggle('is-allsky-hud-collapsed');
    const btn = e.currentTarget;
    btn.textContent = collapsed ? 'แสดงแถบ' : 'พับแถบ';
    btn.setAttribute('aria-expanded', String(!collapsed));
    requestAnimationFrame(() => drawAllSkyChart());
  });
  document.getElementById('allSkyExportPngBtn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    chartsRenderer.exportAllSkyPng?.({ download: true });
  });
  window.__exportAllSkyPng = (opts) => chartsRenderer.exportAllSkyPng?.(opts);
  document.getElementById('allSkyToggleTargetBtn')?.addEventListener('click', () => {
    state.targetHidden = !state.targetHidden;
    syncTargetToggleUI();
    syncImmersiveHudPills();
    drawAllSkyChart();
    drawCelestialSphere();
  });
  const bindSkyChip = (chipId, chkEl, stateKey) => {
    document.getElementById(chipId)?.addEventListener('click', () => {
      state[stateKey] = !state[stateKey];
      if (chkEl) chkEl.checked = state[stateKey];
      syncAllSkyQuickChips();
      updateLayerCountBadges();
      syncImmersiveHudPills();
      drawAllSkyChart();
    });
  };
  bindSkyChip('skyChipLines', el.chkSkyConstLines, 'skyShowConstLines');
  bindSkyChip('skyChipConNames', el.chkSkyConstNames, 'skyShowConstNames');
  bindSkyChip('skyChipStarNames', el.chkSkyStarNames, 'skyShowStarNames');
  bindSkyChip('skyChipSolar', el.chkSkySolar, 'skyShowSolar');
  syncAllSkyQuickChips();

  el.chkSkyConstLines.addEventListener('change', () => { state.skyShowConstLines = el.chkSkyConstLines.checked; syncAllSkyQuickChips(); updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyConstNames.addEventListener('change', () => { state.skyShowConstNames = el.chkSkyConstNames.checked; syncAllSkyQuickChips(); updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyStarNames.addEventListener('change', () => { state.skyShowStarNames = el.chkSkyStarNames.checked; syncAllSkyQuickChips(); syncImmersiveHudPills(); updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyGrid.addEventListener('change', () => { state.skyShowGrid = el.chkSkyGrid.checked; updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyMeridian.addEventListener('change', () => { state.skyShowMeridian = el.chkSkyMeridian.checked; updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyCardinals.addEventListener('change', () => { state.skyShowCardinals = el.chkSkyCardinals.checked; updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyEq.addEventListener('change', () => { state.skyShowEq = el.chkSkyEq.checked; updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkyEcl.addEventListener('change', () => { state.skyShowEcl = el.chkSkyEcl.checked; updateLayerCountBadges(); drawAllSkyChart(); });
  el.chkSkySolar.addEventListener('change', () => { state.skyShowSolar = el.chkSkySolar.checked; syncAllSkyQuickChips(); updateLayerCountBadges(); drawAllSkyChart(); });
  el.skyMagLimitSelect.addEventListener('change', () => {
    state.skyMagLimit = parseFloat(el.skyMagLimitSelect.value) || 4.5;
    drawAllSkyChart();
  });

  el.chkShowVisZones.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showVisZones = el.chkShowVisZones.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowGalactic.addEventListener('change', () => {
    clearActivePresetHighlight();
    state.showGalactic = el.chkShowGalactic.checked;
    updateLayerCountBadges();
    drawCelestialSphere();
  });
  el.chkShowSepArc3D.addEventListener('change', () => {
    state.showSepArc3D = el.chkShowSepArc3D.checked;
    drawCelestialSphere();
  });
  el.sepObjASelect.addEventListener('change', () => {
    state.sepObjA = el.sepObjASelect.value;
    renderOutputs();
  });
  el.sepObjBSelect.addEventListener('change', () => {
    state.sepObjB = el.sepObjBSelect.value;
    renderOutputs();
  });



  function clearTargetSelection() {
    state.targetHidden = true;
    state.highlightedConstName = '';
    state.customTargetLabel = '';
    syncTargetToggleUI();
    updateLayerCountBadges();
    renderOutputs();
  }

  let skyChipNodes = null;

  function ensureSkyChipNodes() {
    if (skyChipNodes || !el.skyInspectChip) return skyChipNodes;
    el.skyInspectChip.replaceChildren();

    const ph = document.createElement('span');
    ph.className = 'stage-info-placeholder hidden';
    ph.textContent = 'ยังไม่ได้เลือกวัตถุเป้าหมาย — คลิกหรือแตะดาว / ดาวเคราะห์บนแผนที่เพื่อดูข้อมูล';

    const txtWrap = document.createElement('span');
    txtWrap.style.flex = '1';
    txtWrap.style.minWidth = '0';
    txtWrap.style.overflow = 'hidden';
    txtWrap.style.textOverflow = 'ellipsis';
    txtWrap.style.whiteSpace = 'nowrap';
    const strong = document.createElement('strong');
    const metaSpan = document.createElement('span');
    metaSpan.style.opacity = '0.82';
    metaSpan.style.marginLeft = '6px';
    metaSpan.style.fontFamily = 'var(--mono)';
    txtWrap.append(strong, metaSpan);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'stage-info-close';
    closeBtn.setAttribute('data-tooltip', 'ซ่อนวงเป้าหมาย');
    closeBtn.setAttribute('data-tooltip-kbd', 'Esc');
    closeBtn.setAttribute('aria-label', 'ซ่อนวงเป้าหมาย');
    closeBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>';
    closeBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      clearTargetSelection();
    });

    el.skyInspectChip.append(ph, txtWrap, closeBtn);
    skyChipNodes = { ph, txtWrap, strong, metaSpan, closeBtn };
    return skyChipNodes;
  }

  function syncSkyInspectChipLive() {
    if (!el.skyInspectChip || state.activeTab !== 'allsky') return;
    const n = ensureSkyChipNodes();
    if (!n) return;

    if (state.targetHidden) {
      el.skyInspectChip.className = 'sky-inspect-chip stage-info-bar is-empty';
      n.ph.classList.remove('hidden');
      n.txtWrap.classList.add('hidden');
      n.closeBtn.classList.add('hidden');
      return;
    }

    el.skyInspectChip.className = 'sky-inspect-chip stage-info-bar';
    n.ph.classList.add('hidden');
    n.txtWrap.classList.remove('hidden');
    n.closeBtn.classList.remove('hidden');

    const mainTitle = state.highlightedConstName && !getTargetDisplayName().includes(state.highlightedConstName.split(' (')[0])
      ? `${getTargetDisplayName()} • ${state.highlightedConstName}`
      : getTargetDisplayName();
    n.strong.textContent = mainTitle;

    const vmagPart = Number.isFinite(state.customInspectVmag) ? `Vmag ${state.customInspectVmag.toFixed(2)} • ` : '';
    n.metaSpan.textContent = `${vmagPart}Az ${state.azDeg.toFixed(1)}° • Alt ${state.altDeg >= 0 ? '+' : ''}${state.altDeg.toFixed(1)}°`;
  }

  if (el.clearTargetBtn) {
    el.clearTargetBtn.addEventListener('click', clearTargetSelection);
  }

  document.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
    const isInteractive = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'SUMMARY';
    if (e.code === 'Space' && !isInteractive && !(el.guideDialog && el.guideDialog.open)) {
      e.preventDefault();
      togglePlayTime();
      return;
    }

    // Global stage hotkeys: F (fullscreen), + / - (zoom), 0 (reset camera)
    if (!isInteractive && !e.ctrlKey && !e.metaKey && !e.altKey && !(el.guideDialog && el.guideDialog.open)) {
      if (e.key === 'f' || e.key === 'F') {
        if (document.body.classList.contains('sph-immersive-tab')) {
          e.preventDefault();
          toggleStageFullscreen(el.sphereStageShell || el.canvasStage, el.sphereFullscreenBtn);
          return;
        }
      } else if (document.body.classList.contains('sph-immersive-tab') && el.panelGui?.classList.contains('active')) {
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          state.camZoom = clamp(state.camZoom * 1.1, 0.65, 2.2);
          syncSphereControlHint();
          requestSphereRedraw();
          return;
        } else if (e.key === '-') {
          e.preventDefault();
          state.camZoom = clamp(state.camZoom / 1.1, 0.65, 2.2);
          syncSphereControlHint();
          requestSphereRedraw();
          return;
        } else if (e.key === '0') {
          e.preventDefault();
          if (state.sphereViewMode === 'inside') { aimInsideCameraTo(state.latDeg < 0 ? 0 : 180, 25); }
          else { state.camAz = 132 * DEG2RAD; state.camEl = 24 * DEG2RAD; }
          state.camZoom = 1.0;
          syncSphereControlHint();
          requestSphereRedraw();
          return;
        }
      }
    }

    if (e.key === 'Escape') {
      if (el.guideDialog && el.guideDialog.open) return;

      const openPopovers = document.querySelectorAll('.layers-popover:popover-open, .layers-popover.is-popover-open');
      if (openPopovers.length > 0) {
        openPopovers.forEach((pop) => {
          if (typeof pop.hidePopover === 'function') {
            try { pop.hidePopover(); } catch (_err) {}
          }
          pop.classList.remove('is-popover-open');
        });
        return;
      }

      const pseudoFs = document.querySelector('.stage-pseudo-fullscreen');
      if (pseudoFs) {
        pseudoFs.classList.remove('stage-pseudo-fullscreen');
        syncFullscreenUI();
        return;
      }

      if (el.quickSkySearchDropdown && !el.quickSkySearchDropdown.classList.contains('hidden')) {
        closeQuickSearchDropdown();
        return;
      }
      if (document.body.classList.contains('mobile-sidebar-open')) {
        closeMobileSidebar();
        return;
      }
      if (!state.targetHidden) {
        clearTargetSelection();
      }
    }
  });

  function selectPresetObjectById(presetId, opts = {}) {
    state.targetHidden = false;
    state.customInspectVmag = null;
    setConversionDirection('eq2horiz');
    state.selectedStarId = presetId;
    state.customTargetLabel = '';
    state.highlightedConstName = '';
    el.starPresetSelect.value = presetId;
    const foundStar = [...BUILTIN_STARS, ...customStars].find((s) => s.id === presetId);
    if (foundStar) {
      state.raDeg = mod360(foundStar.raDeg);
      state.decDeg = clamp(foundStar.decDeg, -90, 90);
      syncEqInputsFromState('directSelect');
    }
    updateStarMetaUI();
    renderOutputs();
    if (state.activeTab === 'gui' && opts.aimCamera !== false) {
      aimInsideCameraToTarget();
    }
    if (state.activeTab === 'gui') requestSphereRedraw();
  }

  function selectSkyStarKey(starKey, explicitConstName, opts = {}) {
    const st = SKY_STARS[starKey];
    if (!st) return;
    state.targetHidden = false;
    state.customInspectVmag = st.mag;
    const conName = explicitConstName || findConstellationForKey(starKey);
    const mappedBuiltin = BUILTIN_BY_SKYKEY[starKey];

    setConversionDirection('eq2horiz');
    if (mappedBuiltin && !explicitConstName) {
      state.selectedStarId = mappedBuiltin;
      state.customTargetLabel = '';
      el.starPresetSelect.value = mappedBuiltin;
      const bStar = BUILTIN_STARS.find((b) => b.id === mappedBuiltin);
      if (bStar) {
        state.raDeg = mod360(bStar.raDeg);
        state.decDeg = clamp(bStar.decDeg, -90, 90);
      }
    } else {
      state.selectedStarId = 'manual';
      el.starPresetSelect.value = 'manual';
      state.raDeg = mod360(st.ra);
      state.decDeg = clamp(st.dec, -90, 90);
      state.customTargetLabel = explicitConstName
        ? `${explicitConstName.split(' (')[0]}${st.name ? ' (' + st.name + ')' : ''}`
        : (st.name || (conName ? `ดาวใน ${conName.split(' (')[0]}` : starKey));
    }

    state.highlightedConstName = conName;
    syncEqInputsFromState('skyClick');
    updateStarMetaUI();
    if (state.selectedStarId === 'manual' && conName) {
      el.starMetaHint.textContent = conName;
    }
    renderOutputs();
    if (state.activeTab === 'gui' && opts.aimCamera !== false) {
      aimInsideCameraToTarget();
    }
    if (state.activeTab === 'gui') requestSphereRedraw();
  }



  // 2) Click-to-Select & Inspect on 2D Sky Chart (clicking empty space deselects/hides target)
  el.allSkyCanvas.addEventListener('click', (e) => {
    const rect = el.allSkyCanvas.getBoundingClientRect();
    const size = Math.min(rect.width, rect.height);
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    if (size <= 0) return;

    let best = null;
    let bestDist = 16;
    chartsRenderer.getLast2DHitItems().forEach((it) => {
      const d = Math.hypot(it.px - mx, it.py - my);
      if (d < bestDist) { bestDist = d; best = it; }
    });

    if (best) {
      if (best.kind === 'preset') {
        selectPresetObjectById(best.id);
      } else if (best.kind === 'skystar') {
        selectSkyStarKey(best.key);
      }
    } else if (!state.targetHidden) {
      clearTargetSelection();
    }
  });

  // 3) Quick Search across Sun, Moon, 5 Planets, Named Stars & All 88 Constellations
  function buildQuickSearchItems() {
    const list = [
      { title: 'ดวงอาทิตย์ (Sun)', meta: 'ระบบสุริยะ', search: 'ดวงอาทิตย์ sun solar', action: () => selectPresetObjectById('sun') },
      { title: 'ดวงจันทร์ (Moon)', meta: 'ระบบสุริยะ', search: 'ดวงจันทร์ moon lunar', action: () => selectPresetObjectById('moon') }
    ];

    PLANET_CATALOG.forEach((p) => {
      list.push({
        title: `${p.sym} ${p.name}`,
        meta: 'ดาวเคราะห์',
        search: `${p.name} ${p.shortName}`.toLowerCase(),
        action: () => selectPresetObjectById(p.id)
      });
    });

    customStars.forEach((cs) => {
      list.push({
        title: `★ ${cs.name}`,
        meta: 'ดาวที่บันทึกเพิ่ม',
        search: cs.name.toLowerCase(),
        action: () => selectPresetObjectById(cs.id)
      });
    });

    BUILTIN_STARS.forEach((bs) => {
      list.push({
        title: `★ ${bs.name}`,
        meta: bs.meta,
        search: `${bs.name} ${bs.meta}`.toLowerCase(),
        action: () => selectPresetObjectById(bs.id)
      });
    });

    // Named stars in SKY_STARS not already in BUILTIN_BY_SKYKEY
    Object.keys(SKY_STARS).forEach((k) => {
      if (BUILTIN_BY_SKYKEY[k]) return;
      const st = SKY_STARS[k];
      if (!st.name) return;
      const con = findConstellationForKey(k);
      list.push({
        title: `✦ ${st.name}`,
        meta: con ? `${con.split(' (')[0]} • Mag ${st.mag.toFixed(1)}` : `Mag ${st.mag.toFixed(1)}`,
        search: `${st.name} ${con}`.toLowerCase(),
        action: () => selectSkyStarKey(k)
      });
    });

    // All 88 Official IAU Constellations (selects brightest star in constellation & highlights stick figure)
    CONSTELLATIONS.forEach((con) => {
      let brightestKey = con.stars[0];
      let bestMag = 99;
      con.stars.forEach((k) => {
        if (SKY_STARS[k] && SKY_STARS[k].mag < bestMag) {
          bestMag = SKY_STARS[k].mag;
          brightestKey = k;
        }
      });
      list.push({
        title: `⊹ กลุ่มดาว ${con.name}`,
        meta: 'กลุ่มดาว IAU',
        search: `กลุ่มดาว ${con.name}`.toLowerCase(),
        action: () => selectSkyStarKey(brightestKey, con.name)
      });
    });

    return list;
  }

  let currentQuickMatches = [];

  let activeQuickIdx = -1;
  function closeQuickSearchDropdown() {
    el.quickSkySearchDropdown.classList.add('hidden');
    el.quickSkySearchInput.setAttribute('aria-expanded', 'false');
    activeQuickIdx = -1;
  }

  function updateQuickHighlight() {
    const btns = el.quickSkySearchDropdown.querySelectorAll('.quick-search-item');
    btns.forEach((btn, idx) => {
      const isAct = idx === activeQuickIdx;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
      if (isAct) btn.scrollIntoView({ block: 'nearest' });
    });
  }

  function renderQuickSearchDropdown(query) {
    const q = query.trim().toLowerCase();
    el.quickSkySearchClearBtn.classList.toggle('hidden', q.length === 0);
    if (!q) {
      closeQuickSearchDropdown();
      currentQuickMatches = [];
      return;
    }

    const all = buildQuickSearchItems();
    currentQuickMatches = all.filter((it) => it.search.includes(q)).slice(0, 14);
    el.quickSkySearchDropdown.replaceChildren();
    activeQuickIdx = currentQuickMatches.length > 0 ? 0 : -1;

    if (currentQuickMatches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'quick-search-empty';
      empty.textContent = 'ไม่พบชื่อดาวหรือกลุ่มดาวที่ค้นหา';
      el.quickSkySearchDropdown.appendChild(empty);
    } else {
      currentQuickMatches.forEach((item, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quick-search-item' + (idx === 0 ? ' active' : '');
        btn.setAttribute('role', 'option');
        btn.setAttribute('aria-selected', idx === 0 ? 'true' : 'false');

        const nameSpan = document.createElement('span');
        nameSpan.textContent = item.title;
        const metaSpan = document.createElement('span');
        metaSpan.className = 'quick-search-meta';
        metaSpan.textContent = item.meta;

        btn.append(nameSpan, metaSpan);
        btn.addEventListener('click', () => {
          item.action();
          el.quickSkySearchInput.value = '';
          el.quickSkySearchClearBtn.classList.add('hidden');
          closeQuickSearchDropdown();
        });
        el.quickSkySearchDropdown.appendChild(btn);
      });
    }
    el.quickSkySearchDropdown.classList.remove('hidden');
    el.quickSkySearchInput.setAttribute('aria-expanded', 'true');
  }

  el.quickSkySearchInput.addEventListener('input', () => {
    renderQuickSearchDropdown(el.quickSkySearchInput.value);
  });

  el.quickSkySearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' && currentQuickMatches.length > 0) {
      e.preventDefault();
      activeQuickIdx = (activeQuickIdx + 1) % currentQuickMatches.length;
      updateQuickHighlight();
    } else if (e.key === 'ArrowUp' && currentQuickMatches.length > 0) {
      e.preventDefault();
      activeQuickIdx = (activeQuickIdx - 1 + currentQuickMatches.length) % currentQuickMatches.length;
      updateQuickHighlight();
    } else if (e.key === 'Enter' && currentQuickMatches.length > 0) {
      e.preventDefault();
      const pickIdx = activeQuickIdx >= 0 ? activeQuickIdx : 0;
      currentQuickMatches[pickIdx].action();
      el.quickSkySearchInput.value = '';
      el.quickSkySearchClearBtn.classList.add('hidden');
      closeQuickSearchDropdown();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      closeQuickSearchDropdown();
    }
  });

  el.quickSkySearchClearBtn.addEventListener('click', () => {
    el.quickSkySearchInput.value = '';
    el.quickSkySearchClearBtn.classList.add('hidden');
    closeQuickSearchDropdown();
    el.quickSkySearchInput.focus();
  });

  document.addEventListener('click', (e) => {
    if (el.quickSearchWrap && !el.quickSearchWrap.contains(e.target)) {
      closeQuickSearchDropdown();
    }
  });

  // Initialize App & URL Deep-Link Params
  syncPlayButtonsUI();
  renderLessonsUI();
  generateNewCalcQuiz();
  generateNewBlindChart();
  populateStarSelect();
  setClockToNow();

  const urlInit = parseSkyParams(window.location.search);
  if (Number.isFinite(urlInit.latDeg)) {
    state.latDeg = urlInit.latDeg;
    el.latInput.value = urlInit.latDeg.toFixed(4);
    el.latSlider.value = urlInit.latDeg;
    markCustomLocation();
  }
  if (Number.isFinite(urlInit.lonDeg)) {
    state.lonDeg = urlInit.lonDeg;
    el.lonInput.value = urlInit.lonDeg.toFixed(4);
    el.lonSlider.value = urlInit.lonDeg;
    markCustomLocation();
  }
  if (Number.isFinite(urlInit.tzOffset)) {
    state.tzOffset = urlInit.tzOffset;
    if (el.tzOffset) el.tzOffset.value = String(urlInit.tzOffset);
    markCustomLocation();
  }
  if (urlInit.dateStr) {
    state.dateStr = urlInit.dateStr;
    el.obsDate.value = urlInit.dateStr;
  }
  if (urlInit.timeStr) {
    state.timeStr = urlInit.timeStr;
    el.obsTime.value = state.timeStr;
    const tp = urlInit.timeStr.split(':').map(Number);
    const mins = (tp[0] || 0) * 60 + (tp[1] || 0);
    el.dayMinutesSlider.value = mins;
    el.dayMinutesHint.textContent = `${pad2(tp[0] || 0)}:${pad2(tp[1] || 0)} น.`;
  }
  if (typeof urlInit.useRefraction === 'boolean') {
    setRefraction(urlInit.useRefraction);
  }
  if (typeof urlInit.usePrecession === 'boolean') {
    state.usePrecession = urlInit.usePrecession;
    el.chkPrecession.checked = urlInit.usePrecession;
  }
  if (urlInit.convDir === 'horiz2eq') {
    const hasCustomAz = Number.isFinite(urlInit.azInDeg);
    const hasCustomAlt = Number.isFinite(urlInit.altInDeg);
    if (hasCustomAz) state.revAzDeg = mod360(urlInit.azInDeg);
    if (hasCustomAlt) state.revAltDeg = clamp(urlInit.altInDeg, -90, 90);
    setConversionDirection('horiz2eq', { preserveAz: hasCustomAz, preserveAlt: hasCustomAlt });
  } else if (urlInit.selectedStarId) {
    const foundStar = [...BUILTIN_STARS, ...customStars].find((s) => s.id === urlInit.selectedStarId);
    const isPlanet = PLANET_CATALOG.some((p) => p.id === urlInit.selectedStarId);
    if (foundStar) {
      state.selectedStarId = foundStar.id;
      el.starPresetSelect.value = foundStar.id;
      state.raDeg = foundStar.raDeg;
      state.decDeg = foundStar.decDeg;
    } else if (isPlanet || urlInit.selectedStarId === 'sun' || urlInit.selectedStarId === 'moon') {
      state.selectedStarId = urlInit.selectedStarId;
      el.starPresetSelect.value = urlInit.selectedStarId;
    }
  }
  if (Number.isFinite(urlInit.raDeg) && Number.isFinite(urlInit.decDeg) && urlInit.convDir !== 'horiz2eq') {
    state.raDeg = urlInit.raDeg;
    state.decDeg = urlInit.decDeg;
    if (!urlInit.selectedStarId) {
      state.selectedStarId = 'manual';
      el.starPresetSelect.value = 'manual';
    }
  }
  if (urlInit.preset) {
    applySpherePreset(urlInit.preset);
  }
  if (typeof urlInit.show3DConstellations === 'boolean') {
    state.show3DConstellations = urlInit.show3DConstellations;
    if (state.show3DConstellations && state.selected3DConstellations.size === 0) {
      (DEFAULT_3D_CONSTELLATIONS || []).forEach((n) => state.selected3DConstellations.add(n));
    }
  }
  if (urlInit.timeMode === 'lst') {
    if (Number.isFinite(urlInit.directLstDeg)) {
      state.directLstDeg = mod360(urlInit.directLstDeg);
      if (el.lstDirectDeg) el.lstDirectDeg.value = state.directLstDeg.toFixed(2);
      if (el.lstDirectSlider) el.lstDirectSlider.value = state.directLstDeg.toFixed(1);
    }
    setTimeMode('lst');
  }
  if (urlInit.sphereViewMode === 'inside') {
    setSphereViewMode('inside');
    if (Number.isFinite(urlInit.insideAzDeg) || Number.isFinite(urlInit.insideAltDeg)) {
      aimInsideCameraTo(
        Number.isFinite(urlInit.insideAzDeg) ? urlInit.insideAzDeg : (state.insideAz * RAD2DEG),
        Number.isFinite(urlInit.insideAltDeg) ? urlInit.insideAltDeg : (state.insideAlt * RAD2DEG)
      );
    }
  }

  syncEqInputsFromState('init');
  updateStarMetaUI();
  syncPlayButtonsUI();
  sync3DConstellationsUI();
  syncSphereControlHint();
  updateLayerCountBadges();
  if (window.SphericalTooltip && typeof window.SphericalTooltip.initTooltips === 'function') {
    window.SphericalTooltip.initTooltips();
  }
  // Mirror quick preset buttons placed at the top of #sphereLayersPopover
  document.querySelectorAll('[data-proxy-preset]').forEach((proxyBtn) => {
    proxyBtn.addEventListener('click', () => {
      const targetId = proxyBtn.getAttribute('data-proxy-preset');
      const targetBtn = targetId ? document.getElementById(targetId) : null;
      if (targetBtn) targetBtn.click();
      document.querySelectorAll('[data-proxy-preset]').forEach((b) => {
        b.classList.toggle('active', b === proxyBtn);
      });
    });
  });

  // Polaris Star-Hopping & 10-deg Scale Sub-mode inside #panelAllSky
  const phEl = {
    allSkyMainWrap: document.getElementById('allSkyMainWrap'),
    polarisHuntShell: document.getElementById('polarisHuntShell'),
    skySubModeAllBtn: document.getElementById('skySubModeAllBtn'),
    skySubModePolarisBtn: document.getElementById('skySubModePolarisBtn'),
    phLatSlider: document.getElementById('phLatSlider'),
    phLatOut: document.getElementById('phLatOut'),
    phLstSlider: document.getElementById('phLstSlider'),
    phLstOut: document.getElementById('phLstOut'),
    phToggleConstBtn: document.getElementById('phToggleConstBtn'),
    phToggleHopBtn: document.getElementById('phToggleHopBtn'),
    phToggleAltBtn: document.getElementById('phToggleAltBtn'),
    phToggleRulerBtn: document.getElementById('phToggleRulerBtn'),
    phStackRulerBtn: document.getElementById('phStackRulerBtn'),
    phResetRulerBtn: document.getElementById('phResetRulerBtn'),
    phBackAllSkyBtn: document.getElementById('phBackAllSkyBtn'),
    polarisHuntCanvas: document.getElementById('polarisHuntCanvas'),
    phStatusStrip: document.getElementById('phStatusStrip')
  };

  const PH_DEFAULT_STATUS = 'ลากจาก Merak ผ่าน Dubhe ออกไป 5 เท่า หรือต่อแขนนอกค้างคาวตัดกันแล้วลากผ่าน Navi ออกไป ~5 เท่า';

  function formatLstHHMM(hours) {
    const totalMin = Math.round(((((Number(hours) || 0) % 24) + 24) % 24) * 60) % 1440;
    const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
    const mm = String(totalMin % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  let polarisHuntCtrl = null;
  function ensurePolarisHuntCtrl() {
    if (polarisHuntCtrl || !phEl.polarisHuntCanvas || !window.PolarisHunt) return polarisHuntCtrl;
    const phControlsEl = document.getElementById('polarisHuntControls');
    polarisHuntCtrl = window.PolarisHunt.createPolarisHuntController({
      canvas: phEl.polarisHuntCanvas,
      astro,
      catalogs,
      getState: () => state.polarisHunt,
      onRulerChange: (r) => {
        const active = Boolean(r.active);
        state.polarisHunt.rulerActive = active;
        if (phEl.phToggleRulerBtn) phEl.phToggleRulerBtn.setAttribute('aria-pressed', String(active));
        if (phControlsEl) phControlsEl.classList.toggle('is-ruler-active', active);
        if (phEl.phStatusStrip) {
          if (active) {
            const baseAlt = Number.isFinite(r.baseAltDeg) ? r.baseAltDeg.toFixed(1) : '0.0';
            const tipAlt = Number.isFinite(r.tipAltDeg) ? r.tipAltDeg.toFixed(1) : '0.0';
            const span = Number.isFinite(r.spanDeg) ? r.spanDeg.toFixed(1) : String(r.stacks * 10);
            phEl.phStatusStrip.textContent = `ไม้บรรทัด ${r.stacks}×10° • ฐาน Alt ${baseAlt}° → ปลาย Alt ${tipAlt}° • ระยะเชิงมุม ${span}° (ลากตัวไม้เพื่อย้าย • ดึง ↻ เพื่อหมุน)`;
          } else {
            phEl.phStatusStrip.textContent = PH_DEFAULT_STATUS;
          }
        }
      }
    });
    return polarisHuntCtrl;
  }

  function syncPolarisHuntUI() {
    const ph = state.polarisHunt;
    const phControlsEl = document.getElementById('polarisHuntControls');
    if (phEl.phLatSlider) phEl.phLatSlider.value = String(ph.latDeg);
    if (phEl.phLatOut) phEl.phLatOut.textContent = `${Number(ph.latDeg).toFixed(1)}°N`;
    if (phEl.phLstSlider) phEl.phLstSlider.value = String(ph.lstHours);
    if (phEl.phLstOut) phEl.phLstOut.textContent = formatLstHHMM(ph.lstHours);
    if (phEl.phToggleConstBtn) phEl.phToggleConstBtn.setAttribute('aria-pressed', String(ph.showConstellations));
    if (phEl.phToggleHopBtn) phEl.phToggleHopBtn.setAttribute('aria-pressed', String(ph.showHopping));
    if (phEl.phToggleAltBtn) phEl.phToggleAltBtn.setAttribute('aria-pressed', String(ph.showAltitude));
    if (phEl.phToggleRulerBtn) phEl.phToggleRulerBtn.setAttribute('aria-pressed', String(ph.rulerActive));
    if (phControlsEl) phControlsEl.classList.toggle('is-ruler-active', Boolean(ph.rulerActive));
  }

  function renderPolarisHuntView() {
    if (state.allSkySubMode !== 'polarishunt') return;
    const ctrl = ensurePolarisHuntCtrl();
    if (ctrl) ctrl.render();
  }

  function setAllSkySubMode(subMode) {
    const mode = subMode === 'polarishunt' ? 'polarishunt' : 'allsky';
    state.allSkySubMode = mode;
    const isPh = mode === 'polarishunt';
    const isPhActive = isPh && state.activeTab === 'allsky';
    if (el.panelAllSky) el.panelAllSky.classList.toggle('is-polarishunt-mode', isPh);
    document.body.classList.toggle('sph-polarishunt-active', isPhActive);
    if (phEl.allSkyMainWrap) phEl.allSkyMainWrap.hidden = isPh;
    if (phEl.polarisHuntShell) phEl.polarisHuntShell.hidden = !isPh;
    if (phEl.skySubModeAllBtn) {
      phEl.skySubModeAllBtn.classList.toggle('active', !isPh);
      phEl.skySubModeAllBtn.setAttribute('aria-pressed', String(!isPh));
    }
    if (phEl.skySubModePolarisBtn) {
      phEl.skySubModePolarisBtn.classList.toggle('active', isPh);
      phEl.skySubModePolarisBtn.setAttribute('aria-pressed', String(isPh));
    }
    if (isPh) {
      pauseIfStaticOrAnalysis();
      syncPolarisHuntUI();
      requestAnimationFrame(() => renderPolarisHuntView());
    } else if (state.activeTab === 'allsky') {
      requestAnimationFrame(() => drawAllSkyChart());
    }
    syncContextualControls();
  }

  phEl.skySubModeAllBtn?.addEventListener('click', () => setAllSkySubMode('allsky'));
  phEl.skySubModePolarisBtn?.addEventListener('click', () => setAllSkySubMode('polarishunt'));
  phEl.phBackAllSkyBtn?.addEventListener('click', () => setAllSkySubMode('allsky'));
  phEl.phLatSlider?.addEventListener('input', () => {
    state.polarisHunt.latDeg = clamp(Number(phEl.phLatSlider.value), 5, 60);
    syncPolarisHuntUI();
    renderPolarisHuntView();
  });
  phEl.phLstSlider?.addEventListener('input', () => {
    state.polarisHunt.lstHours = clamp(Number(phEl.phLstSlider.value), 0, 24);
    syncPolarisHuntUI();
    renderPolarisHuntView();
  });
  phEl.phToggleConstBtn?.addEventListener('click', () => {
    state.polarisHunt.showConstellations = !state.polarisHunt.showConstellations;
    syncPolarisHuntUI();
    renderPolarisHuntView();
  });
  phEl.phToggleHopBtn?.addEventListener('click', () => {
    state.polarisHunt.showHopping = !state.polarisHunt.showHopping;
    syncPolarisHuntUI();
    renderPolarisHuntView();
  });
  phEl.phToggleAltBtn?.addEventListener('click', () => {
    state.polarisHunt.showAltitude = !state.polarisHunt.showAltitude;
    syncPolarisHuntUI();
    renderPolarisHuntView();
  });
  phEl.phToggleRulerBtn?.addEventListener('click', () => {
    const ctrl = ensurePolarisHuntCtrl();
    const next = !state.polarisHunt.rulerActive;
    state.polarisHunt.rulerActive = next;
    if (ctrl) ctrl.setRulerActive(next);
    syncPolarisHuntUI();
  });
  phEl.phStackRulerBtn?.addEventListener('click', () => {
    const ctrl = ensurePolarisHuntCtrl();
    state.polarisHunt.rulerActive = true;
    if (ctrl) ctrl.stackRuler();
    syncPolarisHuntUI();
  });
  phEl.phResetRulerBtn?.addEventListener('click', () => {
    const ctrl = ensurePolarisHuntCtrl();
    if (ctrl) ctrl.resetRuler();
    syncPolarisHuntUI();
  });

  // Apply polarishunt deep-link params on startup
  if (urlInit.isEmbed) {
    document.documentElement.classList.add('gg-embed-mode');
  }
  if (urlInit.allSkySubMode === 'polarishunt') {
    state.polarisHunt.latDeg = Number.isFinite(urlInit.latDeg) ? clamp(urlInit.latDeg, 5, 60) : 15;
    state.polarisHunt.lstHours = Number.isFinite(urlInit.polarisLstHours) ? clamp(urlInit.polarisLstHours, 0, 24) : 7.0;
    if (urlInit.polarisGuides === true) {
      state.polarisHunt.showConstellations = true;
      state.polarisHunt.showHopping = true;
      state.polarisHunt.showAltitude = true;
    }
    if (urlInit.polarisRuler === true) {
      state.polarisHunt.rulerActive = true;
    }
    setAllSkySubMode('polarishunt');
    if (state.polarisHunt.rulerActive) {
      const ctrl = ensurePolarisHuntCtrl();
      if (ctrl) ctrl.setRulerActive(true);
    }
  } else {
    syncPolarisHuntUI();
  }

  if (MathRender && typeof MathRender.renderStaticMath === 'function') {
    MathRender.renderStaticMath(document);
  }
  if (urlInit.activeTab) {
    switchTab(urlInit.activeTab);
  } else {
    document.body.classList.toggle('sph-immersive-tab', state.activeTab === 'gui' || state.activeTab === 'allsky');
    document.body.setAttribute('data-active-tab', state.activeTab);
    syncContextualControls();
    renderOutputs();
  }

  if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  document.fonts?.ready?.then(() => { renderOutputs(); }).catch(() => {});
  window.addEventListener('gg-fonts-ready', () => { renderOutputs(); }, { once: true });

})();
