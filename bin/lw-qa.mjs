#!/usr/bin/env node
// The `lw-qa` launcher. It runs the compiled bin in `dist`, so a project module that imports
// `@launchwrighthq/qa/device` writes the registries that the bin reads. It registers the tsx loader
// first, so an entry of `qa.extensions` can be a TypeScript file.
import { register } from 'tsx/esm/api';

register();
await import(new URL('../dist/bin/lw-qa.js', import.meta.url).href);
