// The Firebase file for Android pushes is not in this public repo. EAS gives the build its path in
// GOOGLE_SERVICES_JSON; without it the app builds and runs, only without pushes.
module.exports = ({ config }) => ({ ...config, android: { ...config.android, googleServicesFile: process.env.GOOGLE_SERVICES_JSON } });
