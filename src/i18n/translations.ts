export type LangCode =
  | "en"
  | "hi"
  | "mr"
  | "pa"
  | "gu"
  | "bn"
  | "ta"
  | "te"
  | "kn"
  | "ml"
  | "or";

export interface LanguageOption {
  code: LangCode;
  nativeName: string;
  englishName: string;
  aiLanguageName: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: "en", nativeName: "English", englishName: "English", aiLanguageName: "English" },
  { code: "hi", nativeName: "हिन्दी", englishName: "Hindi", aiLanguageName: "Hindi" },
  { code: "mr", nativeName: "मराठी", englishName: "Marathi", aiLanguageName: "Marathi" },
  { code: "pa", nativeName: "ਪੰਜਾਬੀ", englishName: "Punjabi", aiLanguageName: "Punjabi" },
  { code: "gu", nativeName: "ગુજરાતી", englishName: "Gujarati", aiLanguageName: "Gujarati" },
  { code: "bn", nativeName: "বাংলা", englishName: "Bengali", aiLanguageName: "Bengali" },
  { code: "ta", nativeName: "தமிழ்", englishName: "Tamil", aiLanguageName: "Tamil" },
  { code: "te", nativeName: "తెలుగు", englishName: "Telugu", aiLanguageName: "Telugu" },
  { code: "kn", nativeName: "ಕನ್ನಡ", englishName: "Kannada", aiLanguageName: "Kannada" },
  { code: "ml", nativeName: "മലയാളം", englishName: "Malayalam", aiLanguageName: "Malayalam" },
  { code: "or", nativeName: "ଓଡ଼ିଆ", englishName: "Odia", aiLanguageName: "Odia" },
];

export const INDIAN_STATES: string[] = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry",
];

export const INDIAN_SOIL_TYPES: string[] = [
  "Alluvial soil",
  "Black cotton (Regur) soil",
  "Red & yellow soil",
  "Laterite soil",
  "Loamy soil",
  "Sandy / Arid soil",
  "Mountain / Forest soil",
];

export interface TranslationDict {
  nav: {
    dashboard: string;
    journal: string;
    identify: string;
    studio: string;
    profile: string;
    howItWorks: string;
    about: string;
    signIn: string;
    getStarted: string;
    signOut: string;
    languageLabel: string;
  };
  landing: {
    eyebrow: string;
    titleTop: string;
    titleEm: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    proof: string;
    step1Title: string;
    step1Desc: string;
    step2Title: string;
    step2Desc: string;
    step3Title: string;
    step3Desc: string;
    bottomEyebrow: string;
    bottomTitle: string;
    bottomCta: string;
  };
  auth: {
    registerEyebrow: string;
    loginEyebrow: string;
    registerTitle: string;
    loginTitle: string;
    registerIntro: string;
    loginIntro: string;
    nameLabel: string;
    emailLabel: string;
    passwordLabel: string;
    passwordHint: string;
    createBtn: string;
    signInBtn: string;
    orDivider: string;
    googleBtn: string;
    quickLoginBtn: string;
    haveAccount: string;
    newHere: string;
    privacyNote: string;
  };
  dashboard: {
    eyebrow: string;
    headlineTop: string;
    headlineEm: string;
    welcomePrefix: string;
    quickAnalyzeBtn: string;
    statObservations: string;
    statActiveSeasons: string;
    statTotalCost: string;
    statWeedsLogged: string;
    statStudioLink: string;
    searchEyebrow: string;
    searchTitle: string;
    searchSubtitle: string;
    searchPlaceholder: string;
    searchBtn: string;
    searchSources: string;
    quickIdentifyEyebrow: string;
    quickIdentifyTitle: string;
    fullWorkspace: string;
    seasonsEyebrow: string;
    seasonsTitle: string;
    startSeason: string;
    recentEyebrow: string;
    recentTitle: string;
    identifyWeed: string;
    emptyTitle: string;
    emptyDesc: string;
    emptyCta: string;
  };
  recognize: {
    eyebrow: string;
    titleTop: string;
    titleEm: string;
    subtitle: string;
    backToDashboard: string;
    dropTitle: string;
    dropSubtitle: string;
    dropTypes: string;
    sensitivity: string;
    moreDetections: string;
    higherCertainty: string;
    attachSeason: string;
    noSeason: string;
    analyzeBtn: string;
    sampleBtn: string;
    resultsEyebrow: string;
    resultsWaiting: string;
    searchAdviceBtn: string;
    tipTitle: string;
    tipDesc: string;
  };
  studio: {
    eyebrow: string;
    titleTop: string;
    titleEm: string;
    subtitle: string;
    modeCreate: string;
    modeEdit: string;
    promptLabelCreate: string;
    promptLabelEdit: string;
    promptPlaceholderCreate: string;
    promptPlaceholderEdit: string;
    uploadLabel: string;
    aspectRatioLabel: string;
    resolutionLabel: string;
    groundingToggle: string;
    generateBtn: string;
    editBtn: string;
    presetsLabel: string;
    resultEyebrow: string;
    resultEmpty: string;
    downloadBtn: string;
    historyTitle: string;
    historyEmpty: string;
  };
  seasons: {
    eyebrow: string;
    titleTop: string;
    titleEm: string;
    subtitle: string;
    startBtn: string;
    historyEyebrow: string;
    historyTitle: string;
    inProgress: string;
    completed: string;
    planted: string;
    targetHarvest: string;
    ended: string;
    openSeason: string;
    backAll: string;
    addNoteTitle: string;
    saveTimeline: string;
    exportCsv: string;
  };
  profile: {
    eyebrow: string;
    titleTop: string;
    titleEm: string;
    subtitle: string;
    personalHeading: string;
    farmHeading: string;
    nameLabel: string;
    emailLabel: string;
    farmNameLabel: string;
    stateLabel: string;
    districtLabel: string;
    soilTypeLabel: string;
    languageLabel: string;
    unitLabel: string;
    saveBtn: string;
    accountStatsHeading: string;
    seasonsCount: string;
    scansCount: string;
    studioCount: string;
    exportBtn: string;
    signOutBtn: string;
    providerLabel: string;
    syncNote: string;
  };
  footer: {
    tagline: string;
  };
}

const EN: TranslationDict = {
  nav: {
    dashboard: "Dashboard",
    journal: "Crop Journal",
    identify: "Identify Weeds",
    studio: "Visual Studio",
    profile: "Profile",
    howItWorks: "How it works",
    about: "About",
    signIn: "Sign in",
    getStarted: "Get started",
    signOut: "Sign out",
    languageLabel: "Language",
  },
  landing: {
    eyebrow: "FIELD INTELLIGENCE FOR INDIA",
    titleTop: "Know what’s",
    titleEm: "growing with you.",
    subtitle:
      "Identify weeds from a field photo, track Kharif & Rabi crop seasons, look up live Indian agronomy advice, and visualize field plans in your language.",
    ctaPrimary: "Start identifying",
    ctaSecondary: "See how it works",
    proof: "Built for farmers & agronomists across India",
    step1Title: "Bring us a photo",
    step1Desc: "Upload a clear photo of your crop row or weed patch from any phone.",
    step2Title: "Identify & verify",
    step2Desc: "AI highlights weeds vs. crops and pulls live Indian agronomic guidance.",
    step3Title: "Track every season",
    step3Desc: "Log inputs, costs in ₹, irrigation, and harvest yields in one journal.",
    bottomEyebrow: "YOUR NEXT FIELD NOTE",
    bottomTitle: "Let’s see what’s growing out there.",
    bottomCta: "Create your free account",
  },
  auth: {
    registerEyebrow: "YOUR FIELDNOTE ACCOUNT",
    loginEyebrow: "WELCOME BACK",
    registerTitle: "Let’s get growing.",
    loginTitle: "Good to see you.",
    registerIntro: "Create an account to save your field observations and crop seasons.",
    loginIntro: "Sign in to continue to your farm dashboard.",
    nameLabel: "Your name",
    emailLabel: "Email address",
    passwordLabel: "Password",
    passwordHint: "8 characters minimum",
    createBtn: "Create account",
    signInBtn: "Sign in",
    orDivider: "or",
    googleBtn: "Continue with Google",
    quickLoginBtn: "Quick login (Demo farmer)",
    haveAccount: "Already have an account?",
    newHere: "New to Fieldnote?",
    privacyNote: "Your field notes are yours. We keep your account private.",
  },
  dashboard: {
    eyebrow: "FARMER DASHBOARD",
    headlineTop: "A good day to",
    headlineEm: "take a closer look.",
    welcomePrefix: "Welcome back,",
    quickAnalyzeBtn: "Start weed analysis",
    statObservations: "FIELD OBSERVATIONS",
    statActiveSeasons: "ACTIVE SEASONS",
    statTotalCost: "LOGGED SEASON SPEND",
    statWeedsLogged: "WEEDS FLAGGED",
    statStudioLink: "Open Visual Studio",
    searchEyebrow: "LIVE AGRONOMY & MANDI SEARCH",
    searchTitle: "Ask with Google Search grounding",
    searchSubtitle:
      "Get up-to-date crop advisories, weather/pest alerts, MSP rates, and ICAR weed-control practices in your chosen language.",
    searchPlaceholder: "e.g., Best post-emergence control for Phalaris minor in wheat in Punjab",
    searchBtn: "Search live info",
    searchSources: "Verified web sources",
    quickIdentifyEyebrow: "FIELD IDENTIFICATION",
    quickIdentifyTitle: "Quick weed scan",
    fullWorkspace: "Full analysis workspace",
    seasonsEyebrow: "PLANTING THROUGH HARVEST",
    seasonsTitle: "Crop seasons",
    startSeason: "Start a crop season",
    recentEyebrow: "WEED DETECTION JOURNAL",
    recentTitle: "Recent observations",
    identifyWeed: "Identify a weed",
    emptyTitle: "Your field journal is a blank page.",
    emptyDesc: "Start with a photo. Your analyzed images will be saved here for you.",
    emptyCta: "Make your first observation",
  },
  recognize: {
    eyebrow: "FIELD IDENTIFICATION",
    titleTop: "Take a closer",
    titleEm: "look.",
    subtitle: "Upload a field photo and we’ll highlight likely weeds and crops for you to review.",
    backToDashboard: "Back to dashboard",
    dropTitle: "Drop a field photo here",
    dropSubtitle: "or browse your files",
    dropTypes: "JPG, PNG or WEBP · UP TO 12 MB",
    sensitivity: "Detection sensitivity",
    moreDetections: "More detections",
    higherCertainty: "Higher certainty",
    attachSeason: "Add this weed scan to a crop season",
    noSeason: "No crop season selected",
    analyzeBtn: "Analyze this photo",
    sampleBtn: "Try sample photo",
    resultsEyebrow: "YOUR RESULTS",
    resultsWaiting: "A field in focus.",
    searchAdviceBtn: "Get live weed control guide",
    tipTitle: "A small tip for a better look",
    tipDesc: "Get close enough to see the leaves, use natural light, and keep the plant in focus.",
  },
  studio: {
    eyebrow: "FIELD VISUAL STUDIO",
    titleTop: "Create & edit",
    titleEm: "field visuals.",
    subtitle:
      "Generate agricultural diagrams, crop layout illustrations, or edit your own field photos using text prompts.",
    modeCreate: "Create image",
    modeEdit: "Edit photo",
    promptLabelCreate: "Describe the image to create",
    promptLabelEdit: "Describe how to edit your photo",
    promptPlaceholderCreate:
      "e.g., Clean agricultural diagram showing drip irrigation layout for sugarcane rows in Maharashtra",
    promptPlaceholderEdit:
      "e.g., Highlight broadleaf weeds clearly and add subtle sunlight over the healthy crop rows",
    uploadLabel: "Upload photo to edit (JPG, PNG, WebP)",
    aspectRatioLabel: "Aspect ratio",
    resolutionLabel: "Resolution",
    groundingToggle: "Use Google Search grounding for real-world accuracy",
    generateBtn: "Generate image",
    editBtn: "Apply visual edit",
    presetsLabel: "Quick prompt ideas",
    resultEyebrow: "STUDIO OUTPUT",
    resultEmpty: "Your generated or edited field visual will appear here.",
    downloadBtn: "Download image",
    historyTitle: "Recent studio visuals",
    historyEmpty: "No studio visuals generated yet in this session.",
  },
  seasons: {
    eyebrow: "FROM PLANTING TO HARVEST",
    titleTop: "Your crop",
    titleEm: "seasons.",
    subtitle: "Keep each crop’s photos, field work, weed scans, costs and harvest notes together.",
    startBtn: "Start a crop season",
    historyEyebrow: "YOUR FIELD HISTORY",
    historyTitle: "Every season, in one place.",
    inProgress: "IN PROGRESS",
    completed: "COMPLETED",
    planted: "PLANTED",
    targetHarvest: "TARGET HARVEST",
    ended: "ENDED",
    openSeason: "Open season",
    backAll: "All crop seasons",
    addNoteTitle: "Add a field note",
    saveTimeline: "Save to timeline",
    exportCsv: "Export CSV",
  },
  profile: {
    eyebrow: "FARMER PROFILE & SETTINGS",
    titleTop: "Your farm",
    titleEm: "profile.",
    subtitle: "Manage your Indian regional preferences, language, land units, and saved farm records.",
    personalHeading: "Account details",
    farmHeading: "Farm & regional preferences",
    nameLabel: "Full name",
    emailLabel: "Email address",
    farmNameLabel: "Farm or village name",
    stateLabel: "State / Union Territory",
    districtLabel: "District / Taluka",
    soilTypeLabel: "Primary soil type",
    languageLabel: "Preferred language",
    unitLabel: "Default land area unit",
    saveBtn: "Save profile",
    accountStatsHeading: "Workspace summary",
    seasonsCount: "Crop seasons",
    scansCount: "Weed scans",
    studioCount: "Studio visuals",
    exportBtn: "Download farm journal (CSV)",
    signOutBtn: "Sign out",
    providerLabel: "Sign-in method",
    syncNote: "Google sign-in accounts automatically back up profile & season metadata to Cloud Firestore.",
  },
  footer: {
    tagline: "Thoughtful tools for healthier Indian fields.",
  },
};

type PartialDict = {
  [K in keyof TranslationDict]?: Partial<TranslationDict[K]>;
};

const TRANSLATION_OVERRIDES: Partial<Record<LangCode, PartialDict>> = {
  hi: {
    nav: {
      dashboard: "डैशबोर्ड",
      journal: "फसल डायरी",
      identify: "खरपतवार पहचान",
      studio: "विज़ुअल स्टूडियो",
      profile: "प्रोफ़ाइल",
      howItWorks: "यह कैसे काम करता है",
      about: "हमारे बारे में",
      signIn: "साइन इन",
      getStarted: "शुरू करें",
      signOut: "साइन आउट",
      languageLabel: "भाषा",
    },
    landing: {
      eyebrow: "भारतीय खेती के लिए स्मार्ट सहायता",
      titleTop: "जानें आपके खेत में",
      titleEm: "क्या उग रहा है।",
      subtitle:
        "खेत की फोटो से खरपतवार पहचानें, खरीफ और रबी फसलों का हिसाब रखें, ताज़ा कृषि सलाह खोजें और अपनी भाषा में खेत की योजना बनाएं।",
      ctaPrimary: "पहचान शुरू करें",
      ctaSecondary: "कैसे काम करता है",
      proof: "भारत भर के किसानों और कृषि विशेषज्ञों के लिए",
      bottomEyebrow: "आपकी अगली फ़ील्ड नोट",
      bottomTitle: "आइए देखें खेत में क्या बढ़ रहा है।",
      bottomCta: "मुफ़्त खाता बनाएं",
    },
    dashboard: {
      eyebrow: "किसान डैशबोर्ड",
      headlineTop: "आज का दिन है",
      headlineEm: "खेत को करीब से देखने का।",
      welcomePrefix: "वापसी पर स्वागत है,",
      quickAnalyzeBtn: "खरपतवार जांच शुरू करें",
      statObservations: "खेत निरीक्षण",
      statActiveSeasons: "सक्रिय फसलें",
      statTotalCost: "कुल दर्ज खर्च",
      statWeedsLogged: "पहचाने गए खरपतवार",
      statStudioLink: "विज़ुअल स्टूडियो खोलें",
      searchEyebrow: "ताज़ा कृषि व मंडी खोज",
      searchTitle: "गूगल सर्च से सटीक सलाह पाएं",
      searchSubtitle: "ताज़ा फसल सलाह, कीट चेतावनी, MSP और खरपतवार नियंत्रण अपनी भाषा में पाएं।",
      searchPlaceholder: "जैसे: पंजाब में गेहूं के गुल्ली डंडा खरपतवार का नियंत्रण",
      searchBtn: "ताज़ा जानकारी खोजें",
      searchSources: "विश्वसनीय वेब स्रोत",
      quickIdentifyEyebrow: "खेत की जांच",
      quickIdentifyTitle: "त्वरित खरपतवार स्कैन",
      fullWorkspace: "पूरा विश्लेषण पेज",
      seasonsEyebrow: "बुवाई से कटाई तक",
      seasonsTitle: "फसल सीज़न",
      startSeason: "नया सीज़न शुरू करें",
      recentEyebrow: "खरपतवार डायरी",
      recentTitle: "हालिया निरीक्षण",
      identifyWeed: "खरपतवार पहचानें",
    },
    recognize: {
      eyebrow: "खेत पहचान",
      titleTop: "पास से",
      titleEm: "देखें।",
      subtitle: "खेत की फोटो अपलोड करें, हम संभावित खरपतवार और फसलें चिह्नित करेंगे।",
      backToDashboard: "डैशबोर्ड पर लौटें",
      dropTitle: "यहाँ खेत की फोटो डालें",
      dropSubtitle: "या फ़ाइल चुनें",
      sensitivity: "पहचान संवेदनशीलता",
      analyzeBtn: "फोटो का विश्लेषण करें",
      sampleBtn: "नमूना फोटो आज़माएं",
      searchAdviceBtn: "ताज़ा खरपतवार नियंत्रण गाइड पाएं",
    },
    studio: {
      eyebrow: "फ़ील्ड विज़ुअल स्टूडियो",
      titleTop: "बनाएं और संपादित करें",
      titleEm: "खेत के चित्र।",
      subtitle: "टेक्स्ट प्रॉम्प्ट से कृषि आरेख बनाएं या अपनी खेत की फोटो संपादित करें।",
      modeCreate: "नया चित्र बनाएं",
      modeEdit: "फोटो संपादित करें",
      generateBtn: "चित्र बनाएं",
      editBtn: "संपादन लागू करें",
      downloadBtn: "चित्र डाउनलोड करें",
    },
    seasons: {
      eyebrow: "बुवाई से कटाई तक",
      titleTop: "आपके फसल",
      titleEm: "सीज़न।",
      startBtn: "नया सीज़न शुरू करें",
      inProgress: "प्रगति पर",
      completed: "पूर्ण",
      exportCsv: "CSV डाउनलोड करें",
    },
    profile: {
      eyebrow: "किसान प्रोफ़ाइल व सेटिंग्स",
      titleTop: "आपकी खेती",
      titleEm: "प्रोफ़ाइल।",
      subtitle: "अपना राज्य, मिट्टी का प्रकार, पसंदीदा भाषा और ज़मीन की इकाई चुनें।",
      personalHeading: "खाता विवरण",
      farmHeading: "खेत और क्षेत्रीय प्राथमिकताएं",
      nameLabel: "पूरा नाम",
      emailLabel: "ईमेल पता",
      farmNameLabel: "खेत या गांव का नाम",
      stateLabel: "राज्य / केंद्र शासित प्रदेश",
      districtLabel: "ज़िला / तहसील",
      soilTypeLabel: "मुख्य मिट्टी का प्रकार",
      languageLabel: "पसंदीदा भाषा",
      unitLabel: "ज़मीन मापने की इकाई",
      saveBtn: "प्रोफ़ाइल सहेजें",
      accountStatsHeading: "खाता सारांश",
      seasonsCount: "फसल सीज़न",
      scansCount: "खरपतवार स्कैन",
      studioCount: "स्टूडियो चित्र",
      exportBtn: "फसल डायरी डाउनलोड करें (CSV)",
      signOutBtn: "साइन आउट",
    },
  },
  mr: {
    nav: {
      dashboard: "डॅशबोर्ड",
      journal: "पीक नोंदवही",
      identify: "तण ओळख",
      studio: "व्हिज्युअल स्टुडिओ",
      profile: "प्रोफाइल",
      howItWorks: "हे कसे कार्य करते",
      about: "माहिती",
      signIn: "साइन इन",
      getStarted: "सुरू करा",
      signOut: "बाहेर पडा",
      languageLabel: "भाषा",
    },
    dashboard: {
      eyebrow: "शेतकरी डॅशबोर्ड",
      headlineTop: "शेत जवळून",
      headlineEm: "पाहण्याचा चांगला दिवस.",
      welcomePrefix: "पुन्हा स्वागत आहे,",
      quickAnalyzeBtn: "तण तपासणी सुरू करा",
      statObservations: "शेत नोंदी",
      statActiveSeasons: "सक्रिय हंगाम",
      statTotalCost: "नोंदवलेला खर्च",
      statWeedsLogged: "आढळलेले तण",
      searchEyebrow: "ताजी कृषी व बाजारभाव माहिती",
      searchTitle: "गूगल सर्चद्वारे सल्ला मिळवा",
      searchBtn: "माहिती शोधा",
      seasonsTitle: "पीक हंगाम",
      startSeason: "नवीन हंगाम सुरू करा",
    },
    recognize: {
      eyebrow: "तण ओळख",
      titleTop: "जवळून",
      titleEm: "पहा.",
      analyzeBtn: "फोटो तपासा",
      sampleBtn: "नमुना फोटो वापरा",
      searchAdviceBtn: "तण नियंत्रण मार्गदर्शन मिळवा",
    },
    studio: {
      eyebrow: "व्हिज्युअल स्टुडिओ",
      titleTop: "तयार करा व बदला",
      titleEm: "शेताची चित्रे.",
      modeCreate: "चित्र तयार करा",
      modeEdit: "फोटो संपादित करा",
      generateBtn: "चित्र तयार करा",
      editBtn: "बदल लागू करा",
    },
    profile: {
      eyebrow: "शेतकरी प्रोफाइल",
      titleTop: "तुमचे शेत",
      titleEm: "प्रोफाइल.",
      saveBtn: "प्रोफाइल जतन करा",
      languageLabel: "पसंतीची भाषा",
      stateLabel: "राज्य",
      districtLabel: "जिल्हा / तालुका",
      soilTypeLabel: "मातीचा प्रकार",
      unitLabel: "जमीन मोजण्याचे एकक",
    },
  },
  pa: {
    nav: {
      dashboard: "ਡੈਸ਼ਬੋਰਡ",
      journal: "ਫਸਲ ਡਾਇਰੀ",
      identify: "ਨਦੀਨ ਪਛਾਣ",
      studio: "ਵਿਜ਼ੂਅਲ ਸਟੂਡੀਓ",
      profile: "ਪ੍ਰੋਫਾਈਲ",
      signIn: "ਸਾਈਨ ਇਨ",
      getStarted: "ਸ਼ੁਰੂ ਕਰੋ",
      signOut: "ਸਾਈਨ ਆਊਟ",
      languageLabel: "ਭਾਸ਼ਾ",
    },
    dashboard: {
      eyebrow: "ਕਿਸਾਨ ਡੈਸ਼ਬੋਰਡ",
      headlineTop: "ਖੇਤ ਨੂੰ ਨੇੜਿਓਂ",
      headlineEm: "ਵੇਖਣ ਦਾ ਵਧੀਆ ਦਿਨ।",
      welcomePrefix: "ਜੀ ਆਇਆਂ ਨੂੰ,",
      quickAnalyzeBtn: "ਨਦੀਨ ਜਾਂਚ ਸ਼ੁਰੂ ਕਰੋ",
      searchTitle: "ਗੂਗਲ ਸਰਚ ਨਾਲ ਖੇਤੀ ਸਲਾਹ",
      searchBtn: "ਤਾਜ਼ਾ ਜਾਣਕਾਰੀ ਲੱਭੋ",
      seasonsTitle: "ਫਸਲ ਸੀਜ਼ਨ",
      startSeason: "ਨਵਾਂ ਸੀਜ਼ਨ ਸ਼ੁਰੂ ਕਰੋ",
    },
    profile: {
      eyebrow: "ਕਿਸਾਨ ਪ੍ਰੋਫਾਈਲ",
      titleTop: "ਤੁਹਾਡਾ ਖੇਤ",
      titleEm: "ਪ੍ਰੋਫਾਈਲ।",
      saveBtn: "ਪ੍ਰੋਫਾਈਲ ਸੰਭਾਲੋ",
      languageLabel: "ਪਸੰਦੀਦਾ ਭਾਸ਼ਾ",
    },
  },
  gu: {
    nav: {
      dashboard: "ડેશબોર્ડ",
      journal: "પાક ડાયરી",
      identify: "નીંદણ ઓળખ",
      studio: "વિઝ્યુઅલ સ્ટુડિયો",
      profile: "પ્રોફાઇલ",
      signIn: "સાઇન ઇન",
      getStarted: "શરૂ કરો",
      signOut: "સાઇન આઉટ",
      languageLabel: "ભાષા",
    },
    dashboard: {
      eyebrow: "ખેડૂત ડેશબોર્ડ",
      headlineTop: "ખેતરને નજીકથી",
      headlineEm: "જોવાનો સારો દિવસ.",
      welcomePrefix: "સ્વાગત છે,",
      quickAnalyzeBtn: "નીંદણ તપાસ શરૂ કરો",
      searchTitle: "ગૂગલ સર્ચથી કૃષિ સલાહ",
      searchBtn: "માહિતી શોધો",
      seasonsTitle: "પાકની મોસમ",
      startSeason: "નવી મોસમ શરૂ કરો",
    },
    profile: {
      eyebrow: "ખેડૂત પ્રોફાઇલ",
      titleTop: "તમારું ખેતર",
      titleEm: "પ્રોફાઇલ.",
      saveBtn: "પ્રોફાઇલ સાચવો",
      languageLabel: "પસંદગીની ભાષા",
    },
  },
  bn: {
    nav: {
      dashboard: "ড্যাশবোর্ড",
      journal: "ফসলের ডায়েরি",
      identify: "আগাছা শনাক্তকরণ",
      studio: "ভিজ্যুয়াল স্টুডিও",
      profile: "প্রোফাইল",
      signIn: "সাইন ইন",
      getStarted: "শুরু করুন",
      signOut: "সাইন আউট",
      languageLabel: "ভাষা",
    },
    dashboard: {
      eyebrow: "কৃষক ড্যাশবোর্ড",
      headlineTop: "জমি কাছ থেকে",
      headlineEm: "দেখার ভালো দিন।",
      welcomePrefix: "স্বাগতম,",
      quickAnalyzeBtn: "আগাছা পরীক্ষা শুরু করুন",
      searchTitle: "গুগল সার্চ কৃষি পরামর্শ",
      searchBtn: "তথ্য খুঁজুন",
      seasonsTitle: "ফসলের মৌসুম",
      startSeason: "নতুন মৌসুম শুরু করুন",
    },
    profile: {
      eyebrow: "কৃষক প্রোফাইল",
      titleTop: "আপনার খামার",
      titleEm: "প্রোফাইল।",
      saveBtn: "প্রোফাইল সংরক্ষণ করুন",
      languageLabel: "পছন্দের ভাষা",
    },
  },
  ta: {
    nav: {
      dashboard: "முகப்பு",
      journal: "பயிர் பதிவேடு",
      identify: "களை அடையாளம்",
      studio: "காட்சி ஸ்டுடியோ",
      profile: "சுயவிவரம்",
      signIn: "உள்நுழைய",
      getStarted: "தொடங்கவும்",
      signOut: "வெளியேறு",
      languageLabel: "மொழி",
    },
    dashboard: {
      eyebrow: "விவசாயி டாஷ்போர்டு",
      headlineTop: "வயலை அருகில்",
      headlineEm: "பார்க்க நல்ல நாள்.",
      welcomePrefix: "நல்வரவு,",
      quickAnalyzeBtn: "களை ஆய்வு தொடங்கு",
      searchTitle: "கூகுள் தேடல் வேளாண் ஆலோசனை",
      searchBtn: "தகவல் தேடு",
      seasonsTitle: "பயிர் பருவங்கள்",
      startSeason: "புதிய பருவம் தொடங்கு",
    },
    profile: {
      eyebrow: "விவசாயி சுயவிவரம்",
      titleTop: "உங்கள் பண்ணை",
      titleEm: "சுயவிவரம்.",
      saveBtn: "சுயவிவரத்தை சேமி",
      languageLabel: "விருப்ப மொழி",
    },
  },
  te: {
    nav: {
      dashboard: "డ్యాష్‌బోర్డ్",
      journal: "పంట డైరీ",
      identify: "కలుపు గుర్తింపు",
      studio: "విజువల్ స్టూడియో",
      profile: "ప్రొఫైల్",
      signIn: "సైన్ ఇన్",
      getStarted: "ప్రారంభించండి",
      signOut: "సైన్ అవుట్",
      languageLabel: "భాష",
    },
    dashboard: {
      eyebrow: "రైతు డ్యాష్‌బోర్డ్",
      headlineTop: "పొలాన్ని దగ్గరగా",
      headlineEm: "చూడటానికి మంచి రోజు.",
      welcomePrefix: "స్వాగతం,",
      quickAnalyzeBtn: "కలుపు పరీక్ష ప్రారంభించండి",
      searchTitle: "గూగుల్ సెర్చ్ వ్యవసాయ సలహా",
      searchBtn: "సమాచారం వెతకండి",
      seasonsTitle: "పంట సీజన్లు",
      startSeason: "కొత్త సీజన్ ప్రారంభించండి",
    },
    profile: {
      eyebrow: "రైతు ప్రొఫైల్",
      titleTop: "మీ పొలం",
      titleEm: "ప్రొఫైల్.",
      saveBtn: "ప్రొఫైల్ సేవ్ చేయండి",
      languageLabel: "ఇష్టమైన భాష",
    },
  },
  kn: {
    nav: {
      dashboard: "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್",
      journal: "ಬೆಳೆ ದಿನಚರಿ",
      identify: "ಕಳೆ ಗುರುತಿಸುವಿಕೆ",
      studio: "ವಿಶುವಲ್ ಸ್ಟುಡಿಯೋ",
      profile: "ಪ್ರೊಫೈಲ್",
      signIn: "ಸೈನ್ ಇನ್",
      getStarted: "ಪ್ರಾರಂಭಿಸಿ",
      signOut: "ಸೈನ್ ಔಟ್",
      languageLabel: "ಭಾಷೆ",
    },
    dashboard: {
      eyebrow: "ರೈತ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್",
      headlineTop: "ಹೊಲವನ್ನು ಹತ್ತಿರದಿಂದ",
      headlineEm: "ನೋಡಲು ಉತ್ತಮ ದಿನ.",
      welcomePrefix: "ಸ್ವಾಗತ,",
      quickAnalyzeBtn: "ಕಳೆ ವಿಶ್ಲೇಷಣೆ ಪ್ರಾರಂಭಿಸಿ",
      searchTitle: "ಗೂಗಲ್ ಹುಡುಕಾಟ ಕೃಷಿ ಸಲಹೆ",
      searchBtn: "ಮಾಹಿತಿ ಹುಡುಕಿ",
      seasonsTitle: "ಬೆಳೆ ಋತುಗಳು",
      startSeason: "ಹೊಸ ಋತು ಪ್ರಾರಂಭಿಸಿ",
    },
    profile: {
      eyebrow: "ರೈತ ಪ್ರೊಫೈಲ್",
      titleTop: "ನಿಮ್ಮ ಜಮೀನು",
      titleEm: "ಪ್ರೊಫೈಲ್.",
      saveBtn: "ಪ್ರೊಫೈಲ್ ಉಳಿಸಿ",
      languageLabel: "ಆದ್ಯತೆಯ ಭಾಷೆ",
    },
  },
  ml: {
    nav: {
      dashboard: "ഡാഷ്‌ബോർഡ്",
      journal: "വിള ഡയറി",
      identify: "കള തിരിച്ചറിയൽ",
      studio: "വിഷ്വൽ സ്റ്റുഡിയോ",
      profile: "പ്രൊഫൈൽ",
      signIn: "സൈൻ ഇൻ",
      getStarted: "ആരംഭിക്കുക",
      signOut: "സൈൻ ഔട്ട്",
      languageLabel: "ഭാഷ",
    },
    dashboard: {
      eyebrow: "കർഷക ഡാഷ്‌ബോർഡ്",
      headlineTop: "കൃഷിയിടം അടുത്ത്",
      headlineEm: "കാണാൻ നല്ല ദിവസം.",
      welcomePrefix: "സ്വാഗതം,",
      quickAnalyzeBtn: "കള പരിശോധന തുടങ്ങുക",
      searchTitle: "ഗൂഗിൾ സെർച്ച് കൃഷി ഉപദേശം",
      searchBtn: "വിവരങ്ങൾ തിരയുക",
      seasonsTitle: "വിള സീസണുകൾ",
      startSeason: "പുതിയ സീസൺ തുടങ്ങുക",
    },
    profile: {
      eyebrow: "കർഷക പ്രൊഫൈൽ",
      titleTop: "നിങ്ങളുടെ കൃഷി",
      titleEm: "പ്രൊഫൈൽ.",
      saveBtn: "പ്രൊഫൈൽ സേവ് ചെയ്യുക",
      languageLabel: "ഭാഷ തിരഞ്ഞെടുക്കുക",
    },
  },
  or: {
    nav: {
      dashboard: "ଡ୍ୟାସବୋର୍ଡ",
      journal: "ଫସଲ ଡାଏରୀ",
      identify: "ଅନାବନା ଚିହ୍ନଟ",
      studio: "ଭିଜୁଆଲ୍ ଷ୍ଟୁଡିଓ",
      profile: "ପ୍ରୋଫାଇଲ୍",
      signIn: "ସାଇନ୍ ଇନ୍",
      getStarted: "ଆରମ୍ଭ କରନ୍ତୁ",
      signOut: "ସାଇନ୍ ଆଉଟ୍",
      languageLabel: "ଭାଷା",
    },
    dashboard: {
      eyebrow: "ଚାଷୀ ଡ୍ୟାସବୋର୍ଡ",
      headlineTop: "କ୍ଷେତକୁ ପାଖରୁ",
      headlineEm: "ଦେଖିବାର ଭଲ ଦିନ।",
      welcomePrefix: "ସ୍ୱାଗତ,",
      quickAnalyzeBtn: "ଅନାବନା ଯାଞ୍ଚ ଆରମ୍ଭ କରନ୍ତୁ",
      searchTitle: "ଗୁଗୁଲ୍ ସର୍ଚ୍ଚ କୃଷି ପରାମର୍ଶ",
      searchBtn: "ତଥ୍ୟ ଖୋଜନ୍ତୁ",
      seasonsTitle: "ଫସଲ ଋତୁ",
      startSeason: "ନୂଆ ଋତୁ ଆରମ୍ଭ କରନ୍ତୁ",
    },
    profile: {
      eyebrow: "ଚାଷୀ ପ୍ରୋଫାଇଲ୍",
      titleTop: "ଆପଣଙ୍କ ଜମି",
      titleEm: "ପ୍ରୋଫାଇଲ୍।",
      saveBtn: "ପ୍ରୋଫାଇଲ୍ ସେଭ୍ କରନ୍ତୁ",
      languageLabel: "ପସନ୍ଦର ଭାଷା",
    },
  },
};

export function normalizeLang(raw: unknown): LangCode {
  if (typeof raw !== "string") return "en";
  const code = raw.trim().toLowerCase() as LangCode;
  return SUPPORTED_LANGUAGES.some((l) => l.code === code) ? code : "en";
}

export function getLanguageMeta(code: LangCode): LanguageOption {
  return SUPPORTED_LANGUAGES.find((l) => l.code === code) ?? SUPPORTED_LANGUAGES[0];
}

export function getTranslations(lang: LangCode): TranslationDict {
  if (lang === "en") return EN;
  const overrides = TRANSLATION_OVERRIDES[lang];
  if (!overrides) return EN;
  return {
    nav: { ...EN.nav, ...(overrides.nav ?? {}) },
    landing: { ...EN.landing, ...(overrides.landing ?? {}) },
    auth: { ...EN.auth, ...(overrides.auth ?? {}) },
    dashboard: { ...EN.dashboard, ...(overrides.dashboard ?? {}) },
    recognize: { ...EN.recognize, ...(overrides.recognize ?? {}) },
    studio: { ...EN.studio, ...(overrides.studio ?? {}) },
    seasons: { ...EN.seasons, ...(overrides.seasons ?? {}) },
    profile: { ...EN.profile, ...(overrides.profile ?? {}) },
    footer: { ...EN.footer, ...(overrides.footer ?? {}) },
  };
}
