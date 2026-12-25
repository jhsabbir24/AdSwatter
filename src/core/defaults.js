'use strict';
module.exports = {
  adBlocking: true, tracking: true,
  enabled: true, filterHttps: true, otherPrograms: true, browsingSecurity: true,
  sendDnt: true, hideSearches: true, stripTracking: false, limitCookies: true, cookieMinutes: 180, hideReferrer: false,
  block: { webrtc: false, push: false, location: false },
  showSearchAds: false, adSites: [], adBrowsers: [], // where the person wants to see ads
  pageButton: true, buttonHidden: [], // the small button on web pages, and the sites without it
  parental: false, safeSearch: true, blockPrograms: false, parentalBlock: [], parentalAllow: [],
  allowedSites: [], rules: '', lists: {}, customLists: [], userscripts: [],
  excludedHosts: ['accounts.google.com', 'login.microsoftonline.com', 'login.live.com', 'paypal.com', 'stripe.com', 'wise.com', 'payoneer.com', 'bkash.com', 'nagad.com.bd'],
  upstreamProxy: '',
};
