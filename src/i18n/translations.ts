export type LanguageCode = 'en' | 'ku';

export type BuiltInFolderId = 'general' | 'games' | 'media' | 'documents';

export interface Translations {
  appName: string;
  versionLabel: string;
  tabs: {
    home: string;
    downloads: string;
    settings: string;
  };
  browser: {
    back: string;
    forward: string;
    reload: string;
    goHome: string;
    loading: string;
    offlineTitle: string;
    offlineDesc: string;
    errorTitle: string;
    errorDesc: string;
    retry: string;
    openHome: string;
    scanPageFiles: string;
    downloadLinkDetected: string;
    restrictedSiteNotice: string;
    searchPlaceholder: string;
    searchSubmit: string;
    searchButton: string;
    clearSearch: string;
    recentSearches: string;
    clearRecent: string;
    removeRecent: string;
  };
  downloads: {
    title: string;
    subtitle: string;
    addDownload: string;
    scanPage: string;
    clearCompleted: string;
    pauseAll: string;
    resumeAll: string;
    selectMode: string;
    doneSelecting: string;
    selectedCount: string;
    deleteSelected: string;
    moveSelected: string;
    searchPlaceholder: string;
    sortLabel: string;
    sortNewest: string;
    sortName: string;
    sortSize: string;
    sortProgress: string;
    viewList: string;
    viewFolders: string;
    filterAll: string;
    filterActive: string;
    filterPaused: string;
    filterCompleted: string;
    filterFailed: string;
    emptyTitle: string;
    emptyDesc: string;
    emptyAddBtn: string;
    statusDownloading: string;
    statusPaused: string;
    statusCompleted: string;
    statusFailed: string;
    statusQueued: string;
    pause: string;
    resume: string;
    retry: string;
    saveToDevice: string;
    shareFile: string;
    remove: string;
    deletePermanentConfirm: string;
    unknownSize: string;
    etaLeft: string;
    threadsUnit: string;
    resumableBadge: string;
    singleStreamBadge: string;
    storageUsedLabel: string;
    storageCleanLabel: string;
    folderLabel: string;
    allFolders: string;
    newFolderPlaceholder: string;
    createFolderBtn: string;
    deleteFolderBtn: string;
    chooseFolderBtn: string;
    changeFolderBtn: string;
    deviceFolderDefault: string;
    deviceFolderBtn: string;
    deviceFolderConnected: string;
    deviceFolderUnavailable: string;
    details: string;
    hideDetails: string;
    segmentsTitle: string;
    segmentLabel: string;
    sourceUrlLabel: string;
    copyUrl: string;
    copied: string;
    moveToFolderLabel: string;
    renameLabel: string;
    renameSave: string;
    verifySha256: string;
    computingSha256: string;
    sha256Label: string;
    savedToFolderNotice: string;
    folders: Record<BuiltInFolderId, string>;
    modal: {
      titleNew: string;
      titleConfirm: string;
      modeSingle: string;
      modeBatch: string;
      modeGrab: string;
      urlLabel: string;
      urlPlaceholder: string;
      batchUrlsLabel: string;
      batchUrlsPlaceholder: string;
      batchValidCount: string;
      grabUrlLabel: string;
      grabScanBtn: string;
      grabScanning: string;
      grabEmpty: string;
      grabSelectAll: string;
      grabDownloadSelected: string;
      filenameLabel: string;
      filenamePlaceholder: string;
      folderLabel: string;
      threadsLabel: string;
      sizeDetected: string;
      checkingFile: string;
      selectLocalFile: string;
      selectSaveLocation: string;
      saveLocationChosen: string;
      noFolderChosen: string;
      folderRequiredError: string;
      pickerBlockedHint: string;
      autoStartNote: string;
      askNextTimeLabel: string;
      startDownload: string;
      startBatchDownload: string;
      cancel: string;
      invalidUrl: string;
      htmlPageWarning: string;
    };
  };
  settings: {
    title: string;
    subtitle: string;
    appearanceSection: string;
    themeDesc: string;
    lightMode: string;
    darkMode: string;
    languageSection: string;
    languageDesc: string;
    english: string;
    kurdish: string;
    downloadsSection: string;
    askBeforeDownloadLabel: string;
    askBeforeDownloadDesc: string;
    autoOpenDownloadsLabel: string;
    autoOpenDownloadsDesc: string;
    autoRetryLabel: string;
    autoRetryDesc: string;
    storageSection: string;
    storageMeterDesc: string;
    clearCompletedBtn: string;
    clearAllBtn: string;
    confirmPermanentWipeBtn: string;
    permanentDeleteNote: string;
    installAppTitle: string;
    installAppDesc: string;
    installAppBtn: string;
    iosInstallHint: string;
    aboutDesc: string;
  };
}

export const translations: Record<LanguageCode, Translations> = {
  en: {
    appName: 'IMGW',
    versionLabel: 'Version 1.0.0',
    tabs: {
      home: 'Home',
      downloads: 'Downloads',
      settings: 'Settings',
    },
    browser: {
      back: 'Back',
      forward: 'Forward',
      reload: 'Reload',
      goHome: 'Home',
      loading: 'Loading page inside IMGW...',
      offlineTitle: 'You are offline',
      offlineDesc: 'Check your internet connection and try reloading the page.',
      errorTitle: 'Unable to load this page',
      errorDesc: 'The website could not be reached right now.',
      retry: 'Try Again',
      openHome: 'Return to Home',
      scanPageFiles: 'Scan page for downloadable files',
      downloadLinkDetected: 'Download added to IMGW Downloads',
      restrictedSiteNotice: 'Home browsing stays inside imgytb.blogspot.com',
      searchPlaceholder: 'Search this site...',
      searchSubmit: 'Search site',
      searchButton: 'Search',
      clearSearch: 'Clear search',
      recentSearches: 'Recent searches',
      clearRecent: 'Clear',
      removeRecent: 'Remove search',
    },
    downloads: {
      title: 'Downloads',
      subtitle: 'Choose a folder on your device storage before downloading',
      addDownload: 'New Download',
      scanPage: 'Scan Page',
      clearCompleted: 'Clear Completed',
      pauseAll: 'Pause All',
      resumeAll: 'Resume All',
      selectMode: 'Select',
      doneSelecting: 'Done',
      selectedCount: 'selected',
      deleteSelected: 'Delete Permanently',
      moveSelected: 'Move to Folder',
      searchPlaceholder: 'Search filename or URL...',
      sortLabel: 'Sort',
      sortNewest: 'Newest',
      sortName: 'Name',
      sortSize: 'Size',
      sortProgress: 'Progress',
      viewList: 'List',
      viewFolders: 'Folders',
      filterAll: 'All',
      filterActive: 'Active',
      filterPaused: 'Paused',
      filterCompleted: 'Done',
      filterFailed: 'Failed',
      emptyTitle: 'No downloads found',
      emptyDesc:
        'Click any file link in Home or tap New Download to grab single links, batch URLs, or scan a webpage for APK and archive files.',
      emptyAddBtn: 'Add Download or Scan Page',
      statusDownloading: 'Downloading',
      statusPaused: 'Paused',
      statusCompleted: 'Completed',
      statusFailed: 'Failed',
      statusQueued: 'Queued',
      pause: 'Pause',
      resume: 'Resume',
      retry: 'Retry',
      saveToDevice: 'Save',
      shareFile: 'Share',
      remove: 'Delete',
      deletePermanentConfirm: 'Permanently delete?',
      unknownSize: 'Unknown size',
      etaLeft: 'left',
      threadsUnit: 'threads',
      resumableBadge: 'Resumable',
      singleStreamBadge: 'Single-stream',
      storageUsedLabel: 'App storage used',
      storageCleanLabel: 'Storage clean (0 B)',
      folderLabel: 'Save Location',
      allFolders: 'All Folders',
      newFolderPlaceholder: 'New folder name...',
      createFolderBtn: 'Create Folder',
      deleteFolderBtn: 'Remove Folder',
      chooseFolderBtn: 'Choose Folder',
      changeFolderBtn: 'Change Folder',
      deviceFolderDefault: 'Not selected',
      deviceFolderBtn: 'Choose Device Folder',
      deviceFolderConnected: 'Selected folder',
      deviceFolderUnavailable:
        'Direct device folder picker requires standalone browser mode or the Android app.',
      details: 'Details',
      hideDetails: 'Hide',
      segmentsTitle: 'Parallel Segments',
      segmentLabel: 'Thread',
      sourceUrlLabel: 'Source URL',
      copyUrl: 'Copy URL',
      copied: 'Copied',
      moveToFolderLabel: 'Move to folder',
      renameLabel: 'Rename file',
      renameSave: 'Rename',
      verifySha256: 'Verify SHA-256',
      computingSha256: 'Hashing...',
      sha256Label: 'SHA-256',
      savedToFolderNotice: 'Saved inside folder',
      folders: {
        general: 'General',
        games: 'Games & APKs',
        media: 'Media',
        documents: 'Documents',
      },
      modal: {
        titleNew: 'New Download',
        titleConfirm: 'Confirm Download',
        modeSingle: 'Single File',
        modeBatch: 'Batch URLs',
        modeGrab: 'Grabber',
        urlLabel: 'File URL',
        urlPlaceholder: 'https://example.com/game.apk',
        batchUrlsLabel: 'Paste Multiple Download Links (one per line)',
        batchUrlsPlaceholder: 'https://site.com/game.apk\nhttps://site.com/data.7z',
        batchValidCount: 'valid links ready',
        grabUrlLabel: 'Webpage URL to Scan',
        grabScanBtn: 'Scan Links',
        grabScanning: 'Scanning page...',
        grabEmpty: 'No direct APK, archive, video, or audio links found on this URL yet.',
        grabSelectAll: 'Select All',
        grabDownloadSelected: 'Download Selected',
        filenameLabel: 'File Name',
        filenamePlaceholder: 'Enter file name...',
        folderLabel: 'Device Storage Save Folder',
        threadsLabel: 'Download Threads (Speed Boost)',
        sizeDetected: 'Size',
        checkingFile: 'Checking file & range support...',
        selectLocalFile: 'Import Device File',
        selectSaveLocation: 'Pick Exact Save File',
        saveLocationChosen: 'Device file selected',
        noFolderChosen: 'Choose a folder on your device before downloading',
        folderRequiredError: 'Please choose a folder on your device storage first.',
        pickerBlockedHint:
          'Files will save to your browser Downloads folder.',
        autoStartNote: 'Supports pause/resume and permanent deletion from device storage.',
        askNextTimeLabel: 'Ask for folder and filename before starting downloads',
        startDownload: 'Start Download',
        startBatchDownload: 'Queue All Downloads',
        cancel: 'Cancel',
        invalidUrl: 'Please enter a valid http:// or https:// URL.',
        htmlPageWarning:
          'This link points to a webpage rather than a direct file. Open it in Home or switch to Scan Page.',
      },
    },
    settings: {
      title: 'Settings',
      subtitle: 'Customize IMGW appearance, language & download engine',
      appearanceSection: 'Appearance',
      themeDesc: 'Switch between Light and Dark mode',
      lightMode: 'Light',
      darkMode: 'Dark',
      languageSection: 'Language',
      languageDesc: 'Choose between English and Kurdish',
      english: 'English',
      kurdish: 'کوردی (Kurdish)',
      downloadsSection: 'Download Engine',
      askBeforeDownloadLabel: 'Confirm file & folder before download',
      askBeforeDownloadDesc:
        'Prompt to choose destination folder and filename before starting',
      autoOpenDownloadsLabel: 'Open Downloads tab on start',
      autoOpenDownloadsDesc:
        'Automatically switch to Downloads when a new transfer begins',
      autoRetryLabel: 'Auto-retry failed transfers',
      autoRetryDesc: 'Automatically retry transient network drops up to 2 times',
      storageSection: 'App Storage & Permanent Wipe',
      storageMeterDesc:
        'Deleting files removes all chunks, blobs, and caches permanently from phone app storage.',
      clearCompletedBtn: 'Delete Completed Permanently',
      clearAllBtn: 'Wipe All App Storage',
      confirmPermanentWipeBtn: 'Confirm Permanent Wipe',
      permanentDeleteNote: 'Deletes files permanently and resets app storage to 0 B.',
      installAppTitle: 'Install IMGW on Device',
      installAppDesc: 'Add IMGW to your Android home screen as a standalone app',
      installAppBtn: 'Install App',
      iosInstallHint: 'On iOS Safari: tap Share, then Add to Home Screen.',
      aboutDesc: 'In-app browser & simple file downloader for iMobile Gaming.',
    },
  },
  ku: {
    appName: 'IMGW',
    versionLabel: 'وەشانی 1.0.0',
    tabs: {
      home: 'سەرەکی',
      downloads: 'داگرتنەکان',
      settings: 'ڕێکخستنەکان',
    },
    browser: {
      back: 'گەڕانەوە',
      forward: 'پێشەوە',
      reload: 'نوێکردنەوە',
      goHome: 'سەرەکی',
      loading: 'پەڕەکە لە ناو IMGW دەکرێتەوە...',
      offlineTitle: 'هێڵی ئینتەرنێت نییە',
      offlineDesc: 'تکایە پەیوەندی ئینتەرنێتەکەت بپشکنە و دووبارە هەوڵبدەرەوە.',
      errorTitle: 'نەتوانرا ئەم پەڕەیە بکرێتەوە',
      errorDesc: 'لە ئێستادا ناتوانرێت پەیوەندی بەم ماڵپەڕەوە بکرێت.',
      retry: 'دووبارە هەوڵبدە',
      openHome: 'گەڕانەوە بۆ سەرەکی',
      scanPageFiles: 'پشکنینی پەڕە بۆ فایلە داگرتنەکان',
      downloadLinkDetected: 'داگرتن زیادکرا بۆ بەشی داگرتنەکانی IMGW',
      restrictedSiteNotice: 'گەڕانی سەرەکی تەنها لە ناو imgytb.blogspot.com دەمێنێتەوە',
      searchPlaceholder: 'گەڕان لەم ماڵپەڕە...',
      searchSubmit: 'گەڕان لە ماڵپەڕ',
      searchButton: 'گەڕان',
      clearSearch: 'سڕینەوەی گەڕان',
      recentSearches: 'گەڕانەکانی پێشوو',
      clearRecent: 'سڕینەوە',
      removeRecent: 'لابردنی گەڕان',
    },
    downloads: {
      title: 'داگرتنەکان',
      subtitle: 'پێش داگرتن فۆڵدەرێک لە بیرگەی ئامێرەکەت هەڵبژێرە',
      addDownload: 'داگرتنی نوێ',
      scanPage: 'پشکنینی پەڕە',
      clearCompleted: 'سڕینەوەی تەواوبووەکان',
      pauseAll: 'وەستاندنی هەموو',
      resumeAll: 'بەردەوامبوونی هەموو',
      selectMode: 'دیاریکردن',
      doneSelecting: 'تەواو',
      selectedCount: 'دیاریکراو',
      deleteSelected: 'سڕینەوەی هەمیشەیی',
      moveSelected: 'گواستنەوە بۆ فۆڵدەر',
      searchPlaceholder: 'گەڕان بە ناو یان بەستەر...',
      sortLabel: 'ڕیزکردن',
      sortNewest: 'نوێترین',
      sortName: 'ناو',
      sortSize: 'قەبارە',
      sortProgress: 'ڕێژە',
      viewList: 'لیست',
      viewFolders: 'فۆڵدەرەکان',
      filterAll: 'هەموو',
      filterActive: 'چالاک',
      filterPaused: 'وەستێنراو',
      filterCompleted: 'تەواوبوو',
      filterFailed: 'شکستخواردوو',
      emptyTitle: 'هیچ داگرتنێک نییە',
      emptyDesc:
        'کلیک لە هەر بەستەرێک بکە لە سەرەکی یان کرتە لە داگرتنی نوێ بکە بۆ داگرتنی یەک فایل، چەندین بەستەر، یان پشکنینی ماڵپەڕ.',
      emptyAddBtn: 'زیادکردنی داگرتن یان پشکنینی پەڕە',
      statusDownloading: 'دادەگیرێت',
      statusPaused: 'وەستێنراوە',
      statusCompleted: 'تەواوبوو',
      statusFailed: 'سەرکەوتوو نەبوو',
      statusQueued: 'لە ڕیزدایە',
      pause: 'وەستاندن',
      resume: 'بەردەوامبوون',
      retry: 'دووبارە هەوڵدانەوە',
      saveToDevice: 'پاشەکەوت',
      shareFile: 'هاوبەشکردن',
      remove: 'سڕینەوە',
      deletePermanentConfirm: 'بۆ هەمیشە بسڕدرێتەوە؟',
      unknownSize: 'قەبارە نەزانراوە',
      etaLeft: 'ماوە',
      threadsUnit: 'بەش',
      resumableBadge: 'بەردەوامدەکرێتەوە',
      singleStreamBadge: 'یەک-تەوژم',
      storageUsedLabel: 'بیرگەی بەکارهاتوو',
      storageCleanLabel: 'بیرگە پاکە (0 B)',
      folderLabel: 'شوێنی پاشەکەوتکردن',
      allFolders: 'هەموو فۆڵدەرەکان',
      newFolderPlaceholder: 'ناوی فۆڵدەری نوێ...',
      createFolderBtn: 'دروستکردنی فۆڵدەر',
      deleteFolderBtn: 'لابردنی فۆڵدەر',
      chooseFolderBtn: 'هەڵبژاردنی فۆڵدەر',
      changeFolderBtn: 'گۆڕینی فۆڵدەر',
      deviceFolderDefault: 'دیاری نەکراوە',
      deviceFolderBtn: 'هەڵبژاردنی فۆڵدەری ئامێر',
      deviceFolderConnected: 'فۆڵدەری هەڵبژێردراو',
      deviceFolderUnavailable:
        'هەڵبژاردنی ڕاستەوخۆی فۆڵدەری ئامێر تەنها لە دۆخی سەربەخۆ یان ئەپی ئەندرۆیددا کاردەکات.',
      details: 'وردەکاری',
      hideDetails: 'شاردنەوە',
      segmentsTitle: 'بەشە هاوکاتەکان',
      segmentLabel: 'بەش',
      sourceUrlLabel: 'بەستەری سەرچاوە',
      copyUrl: 'کۆپیکردنی بەستەر',
      copied: 'کۆپی کرا',
      moveToFolderLabel: 'گواستنەوە بۆ فۆڵدەر',
      renameLabel: 'گۆڕینی ناوی فایل',
      renameSave: 'پاشەکەوت',
      verifySha256: 'پشکنینی SHA-256',
      computingSha256: 'حیسابکردن...',
      sha256Label: 'SHA-256',
      savedToFolderNotice: 'پاشەکەوت کرا لە فۆڵدەر',
      folders: {
        general: 'گشتی',
        games: 'یاری و APK',
        media: 'میدیا',
        documents: 'بەڵگەنامەکان',
      },
      modal: {
        titleNew: 'داگرتنی نوێ',
        titleConfirm: 'دڵنیاکردنەوەی داگرتن',
        modeSingle: 'یەک فایل',
        modeBatch: 'چەند بەستەر',
        modeGrab: 'پشکنەر',
        urlLabel: 'بەستەری فایل',
        urlPlaceholder: 'https://example.com/game.apk',
        batchUrlsLabel: 'چەندین بەستەر دابنێ (هەر دێڕێک بەستەرێک)',
        batchUrlsPlaceholder: 'https://site.com/game.apk\nhttps://site.com/data.7z',
        batchValidCount: 'بەستەری دروست ئامادەیە',
        grabUrlLabel: 'بەستەری پەڕە بۆ پشکنین',
        grabScanBtn: 'پشکنین',
        grabScanning: 'پشکنینی پەڕە...',
        grabEmpty: 'هیچ فایلێکی APK، ئەرشیڤ، ڤیدیۆ یان دەنگ لەم پەڕەیەدا نەدۆزرایەوە.',
        grabSelectAll: 'دیاریکردنی هەموو',
        grabDownloadSelected: 'داگرتنی دیاریکراوەکان',
        filenameLabel: 'ناوی فایل',
        filenamePlaceholder: 'ناوی فایل بنووسە...',
        folderLabel: 'فۆڵدەری پاشەکەوتکردن لە بیرگەی ئامێر',
        threadsLabel: 'ژمارەی بەشەکان (خێراتر)',
        sizeDetected: 'قەبارە',
        checkingFile: 'پشکنینی فایل و بەردەوامبوون...',
        selectLocalFile: 'هاوردەکردن لە ئامێرەوە',
        selectSaveLocation: 'دیاریکردنی شوێنی فایل',
        saveLocationChosen: 'شوێنی فایل دیاریکرا',
        noFolderChosen: 'پێش داگرتن فۆڵدەرێک لە بیرگەی ئامێر هەڵبژێرە',
        folderRequiredError: 'تکایە سەرەتا فۆڵدەرێک لە بیرگەی ئامێرەکەت هەڵبژێرە.',
        pickerBlockedHint:
          'فایلەکان لە فۆڵدەری Downloads ی وێبگەڕەکە پاشەکەوت دەکرێن.',
        autoStartNote: 'پشتگیری وەستاندن/بەردەوامبوون و سڕینەوەی هەمیشەیی دەکات.',
        askNextTimeLabel: 'پێش دەستپێکردن فۆڵدەر و ناو بپرسە',
        startDownload: 'دەستپێکردنی داگرتن',
        startBatchDownload: 'زیادکردنی هەموو بەستەرەکان',
        cancel: 'پاشگەزبوونەوە',
        invalidUrl: 'تکایە بەستەرێکی دروستی http:// یان https:// بنووسە.',
        htmlPageWarning:
          'ئەم بەستەرە پەڕەیەکە نەک فایلێکی ڕاستەوخۆ. لە بەشی سەرەکی بیکەرەوە یان پشکنینی پەڕە بەکاربهێنە.',
      },
    },
    settings: {
      title: 'ڕێکخستنەکان',
      subtitle: 'گۆڕینی ڕووکار، زمان و بزوێنەری داگرتنی IMGW',
      appearanceSection: 'ڕووکار',
      themeDesc: 'گۆڕین لە نێوان دۆخی ڕووناک و تاریک',
      lightMode: 'ڕووناک',
      darkMode: 'تاریک',
      languageSection: 'زمان',
      languageDesc: 'هەڵبژاردن لە نێوان ئینگلیزی و کوردی',
      english: 'English',
      kurdish: 'کوردی',
      downloadsSection: 'بزوێنەری داگرتن',
      askBeforeDownloadLabel: 'دڵنیاکردنەوەی فایل و فۆڵدەر پێش داگرتن',
      askBeforeDownloadDesc:
        'پرسیارکردن بۆ هەڵبژاردنی فۆڵدەر و ناوی فایل پێش دەستپێکردن',
      autoOpenDownloadsLabel: 'کردنەوەی بەشی داگرتنەکان لە دەستپێکدا',
      autoOpenDownloadsDesc:
        'گواستنەوەی خۆکار بۆ بەشی داگرتنەکان کاتێک داگرتنێک دەستپێدەکات',
      autoRetryLabel: 'هەوڵدانەوەی خۆکار لە کاتی هەڵەدا',
      autoRetryDesc: 'دووبارە هەوڵدانەوە بۆ بەستەرە پچڕاوەکان تا ٢ جار',
      storageSection: 'بیرگەی ئەپ و سڕینەوەی هەمیشەیی',
      storageMeterDesc:
        'سڕینەوەی فایلەکان هەموو بەشەکان و کاش بۆ هەمیشە لە بیرگەی مۆبایل لادەبات.',
      clearCompletedBtn: 'سڕینەوەی هەمیشەیی تەواوبووەکان',
      clearAllBtn: 'پاککردنەوەی تەواوی بیرگەی ئەپ',
      confirmPermanentWipeBtn: 'دڵنیاکردنەوەی سڕینەوەی هەمیشەیی',
      permanentDeleteNote: 'فایلەکان بۆ هەمیشە دەسڕێتەوە و بیرگە دەکاتەوە بە 0 B.',
      installAppTitle: 'دامەزراندنی IMGW لەسەر ئامێر',
      installAppDesc: 'زیادکردنی IMGW بۆ سەر شاشەی ئەندرۆید وەک ئەپێکی سەربەخۆ',
      installAppBtn: 'دامەزراندنی ئەپ',
      iosInstallHint: 'لە iOS Safari: کرتە لە Share بکە پاشان Add to Home Screen.',
      aboutDesc: 'وێبگەڕی ناو ئەپ و داگرتنکاری سادە بۆ iMobile Gaming.',
    },
  },
};
