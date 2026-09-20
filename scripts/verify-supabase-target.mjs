#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const expectedRef = process.env.FRE_MARKET_SUPABASE_PROJECT_REF || 'euvxqnabgvbmbnofefqt';
const linkedRefPath = path.join(root, 'supabase/.temp/project-ref');

if (!fs.existsSync(linkedRefPath)) {
  throw new Error(`Supabase CLI is not linked. Link project ${expectedRef} before any remote database command.`);
}

const linkedRef = fs.readFileSync(linkedRefPath, 'utf8').trim();
if (linkedRef !== expectedRef) {
  throw new Error(
    `Refusing Supabase operation: CLI is linked to ${linkedRef}, expected fre.market project ${expectedRef}.`,
  );
}

console.log(`Supabase target verified: ${expectedRef}`);
