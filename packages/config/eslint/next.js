import { globalIgnores } from "eslint/config";
import pluginReactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import pluginNext from "@next/eslint-plugin-next";
// eslint-plugin-jsx-a11y 6.10.2 declares eslint ^9 as its peer; it is checked to run on
// eslint 10 (pnpm lint passes, the rules report). Revisit when a release lists eslint 10.
import pluginJsxA11y from "eslint-plugin-jsx-a11y";
import { config as baseConfig } from "./base.js";

/**
 * The NEXT_PUBLIC_* restriction below. Exported so an app config that adds more
 * no-restricted-syntax selectors for some files can keep it (flat config replaces the
 * whole selector list per rule).
 */
export const nextPublicEnvSelector = {
  selector:
    "MemberExpression[object.object.name='process'][object.property.name='env'][property.name!=/^NEXT_PUBLIC_/]",
  message: "Only NEXT_PUBLIC_* variables may be used in the web app.",
};

/**
 * A custom ESLint configuration for libraries that use Next.js.
 *
 * @type {import("eslint").Linter.Config[]}
 * */
export const nextJsConfig = [
  ...baseConfig,
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.serviceworker,
      },
    },
  },
  {
    plugins: {
      "@next/next": pluginNext,
    },
    rules: {
      ...pluginNext.configs.recommended.rules,
      ...pluginNext.configs["core-web-vitals"].rules,
    },
  },
  pluginReactHooks.configs.flat.recommended,
  pluginJsxA11y.flatConfigs.recommended,
  {
    // Next.js requires default exports from pages and layouts.
    files: ["app/**/{page,layout,error,global-error,not-found,apple-icon}.tsx"],
    rules: {
      "no-restricted-exports": "off",
    },
  },
  {
    // Only NEXT_PUBLIC_* variables may be used in the web app, read as
    // process.env.NEXT_PUBLIC_X so Next.js can inline them.
    rules: {
      "no-restricted-syntax": ["error", nextPublicEnvSelector],
    },
  },
  {
    // The web config module is the only place that reads process.env.
    files: ["shared/config.ts"],
    rules: {
      "no-restricted-properties": "off",
    },
  },
  {
    // shared/env-mode.ts may read process.env.NODE_ENV (inlined by Next.js), and nothing else.
    files: ["shared/env-mode.ts"],
    rules: {
      "no-restricted-properties": "off",
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "MemberExpression[object.object.name='process'][object.property.name='env'][property.name!='NODE_ENV']",
          message: "shared/env-mode.ts may only read process.env.NODE_ENV.",
        },
      ],
    },
  },
  {
    files: ["next.config.js"],
    rules: {
      "no-restricted-syntax": "off",
    },
  },
];
