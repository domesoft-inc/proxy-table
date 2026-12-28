// Whether identical cards on a battlefield share one pile with a number on it. This screen only.
import { getPref, onPref, setPref } from '../prefs.js';

const KEY = 'groupCards';

export const groupsCards = (): boolean => getPref(KEY, true);
export const setGroupsCards = (on: boolean): void => setPref(KEY, on);
export const onGroupsCards = (fn: () => void): (() => void) => onPref(KEY, fn);
