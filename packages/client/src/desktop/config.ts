// Where the desktop app finds the group's cards: the address of the script that lists the shared
// card folder (tools/drive-manifest/Code.gs, deployed by someone who can read that folder).
// POSSIBLE POINT OF FAILURE: this is built into every installed app. If the script is ever put up as a
// new deployment its address changes, and apps already installed go on using this one until they update.
export const MANIFEST_URL = 'https://script.google.com/macros/s/AKfycbxawbDJiQfnsjAJWRFD6X-TB3AZIH_jKoQt4xZOaZ7xdP4gRlHX7lVCzDaT-qb6Gak/exec';
