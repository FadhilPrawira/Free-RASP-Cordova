#!/usr/bin/env node
/**
 * addKotlinSerializationClasspath.js
 *
 * Workaround for OutSystems MABS: the Extensibility Configuration JSON schema
 * has no field to add a buildscript classpath to the project's ROOT
 * platforms/android/build.gradle, but freeRASP's Android implementation
 * applies the legacy-style Gradle plugin:
 *
 *     apply plugin: 'kotlinx-serialization'
 *
 * (see src/android/talsec.gradle), which requires this classpath to already
 * be declared in that root build.gradle's buildscript { dependencies { } }
 * block:
 *
 *     classpath "org.jetbrains.kotlin:kotlin-serialization:<kotlin-version>"
 *
 * Official Talsec docs confirm this is a required manual step for Cordova
 * projects (https://docs.talsec.app/freerasp/freerasp/integration/cordova) —
 * it is not something the plugin can declare for itself via plugin.xml, since
 * Cordova's <framework type="gradleReference"> only reaches the APP module's
 * build.gradle, not the root one. This hook does that edit programmatically,
 * right before Gradle runs, by patching the generated root build.gradle file.
 *
 * KOTLIN_VERSION below must match the Kotlin version actually used by the
 * build toolchain that will run this build (NOT the version requested by this
 * plugin's own "GradlePluginKotlinVersion" preference in plugin.xml, since
 * OutSystems MABS pins its own Kotlin version regardless of that preference).
 *   - OutSystems MABS 12 toolchain -> Kotlin 1.9.24 (use the v7.4.1 base of
 *     this plugin for that toolchain instead; freeRASP >=8.0.0 hard-requires
 *     Kotlin >=2.0.0 and will not run correctly on 1.9.24 regardless of this
 *     fix)
 *   - OutSystems MABS 13 toolchain -> Kotlin 2.2.10 (this file's default)
 *
 * Update KOTLIN_VERSION here whenever the target MABS toolchain's Kotlin
 * version changes, then commit the change to this fork.
 */

const fs = require('fs');
const path = require('path');

// ---- Configure this to match the actual build toolchain's Kotlin version ----
const KOTLIN_VERSION = '2.2.10'; // OutSystems MABS 13 toolchain
// ------------------------------------------------------------------------------

const MARKER = 'org.jetbrains.kotlin:kotlin-serialization';
const CLASSPATH_LINE = `        classpath "org.jetbrains.kotlin:kotlin-serialization:${KOTLIN_VERSION}"`;

module.exports = function (context) {
  const gradleFilePath = path.join(
    context.opts.projectRoot,
    'platforms/android/build.gradle'
  );

  if (!fs.existsSync(gradleFilePath)) {
    // Nothing to patch yet (shouldn't normally happen at the before_compile
    // hook stage, since the android platform's root build.gradle is written
    // during `cordova prepare`, which always runs before `before_compile`).
    console.log(
      `[addKotlinSerializationClasspath] ${gradleFilePath} not found, skipping.`
    );
    return;
  }

  const gradleFile = fs.readFileSync(gradleFilePath, 'utf8');

  if (gradleFile.includes(MARKER)) {
    // Already patched in a previous build/prepare cycle - don't duplicate it.
    console.log(
      '[addKotlinSerializationClasspath] classpath already present, skipping.'
    );
    return;
  }

  // Find the first `dependencies { ... }` block that sits inside a
  // `buildscript { ... }` block, and insert our classpath line right after
  // its opening brace.
  const match = gradleFile.match(/buildscript\s*\{[\s\S]*?dependencies\s*\{[^\n]*\n/);

  if (!match) {
    throw new Error(
      `[addKotlinSerializationClasspath] Could not find a buildscript { dependencies { ... } } ` +
      `block to patch in ${gradleFilePath}. The root build.gradle template may have changed ` +
      `shape in this OutSystems MABS toolchain version - inspect the file manually and update ` +
      `this hook's regex accordingly.`
    );
  }

  const insertAt = match.index + match[0].length;
  const updated =
    gradleFile.slice(0, insertAt) + CLASSPATH_LINE + '\n' + gradleFile.slice(insertAt);

  fs.writeFileSync(gradleFilePath, updated, 'utf8');

  console.log(
    `[addKotlinSerializationClasspath] Injected "${MARKER}:${KOTLIN_VERSION}" ` +
    `classpath into ${gradleFilePath}`
  );
};