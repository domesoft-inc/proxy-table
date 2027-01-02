// Writes what record.py is to record, as JSON, to standard output: npx tsx scripts/booth-voices/list.ts > clips.json
import { toRecord } from '../../packages/rules/src/booth/recording.js';

process.stdout.write(JSON.stringify(toRecord()));
