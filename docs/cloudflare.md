# Deploy Studio to Cloudflare Pages

The Pages site is static. The editor runs geometry, pathfinding and optimization
in a **browser Web Worker**. No Cloudflare Worker, Pages Functions, Docker,
Python service or paid compute plan is required. Imported plans and edited data
stay on the device. Browser storage is per origin: use **Export → JSON** and
**Import** to move plans between the Python editor, previews and the hosted site.

## Deploy from Git (recommended)

1. Commit and push the web code including [the compiled triangulator](../web/public/cdt.wasm)
   and [package-lock.json](../package-lock.json). No submodule checkout is needed for the web build.
2. In **Workers & Pages**, create a **Pages** project and connect the repository.
   Select the branch containing these changes as the production branch.
3. Configure the project, then select **Save and Deploy**:

   | Setting | Value |
   | --- | --- |
   | Project name | `flowportals` or an available name |
   | Root directory | Repository root |
   | Framework | Vite |
   | Build command | `npm run build` |
   | Output directory | `dist` |
   | Node.js | 24 (pinned in [.node-version](../.node-version)) |

   If you change the project name, update [wrangler.jsonc](../wrangler.jsonc)
   to match. Pages installs npm dependencies during the build. Do not publish
   `studio/` directly: the unbundled editor is wired to the local Python API.

## Alternative: direct upload

Choose either this method or [Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/).
A [Direct Upload project](https://developers.cloudflare.com/pages/get-started/direct-upload/)
cannot be switched to Git integration later without creating a new project.
Run from the repository root with Node.js 24:

```sh
npm ci
npm run build
npx wrangler@4.170.0 login
npx wrangler@4.170.0 pages project create flowportals
npx wrangler@4.170.0 pages deploy dist --project-name flowportals
```

Create the project only once. When prompted, use your intended production branch;
a deploy from a different branch creates a preview. Use the URL printed by Wrangler.

## Check the site

Run `npm run preview` after building, or open the Pages URL. Maple Residence should
load automatically. Open **Examples**, try a different plan, optimize, then replay
and apply the result. Only site assets (including `cdt.wasm`) should be requested,
not `/api/*`. Keep [the response headers](../web/public/_headers): the CSP permits
same-origin worker scripts and WebAssembly compilation without allowing JS eval.

## Maintaining the browser engine

- `npm test` exercises the UI helpers, import, editing, searches and replay.
- `npm run test:parity` needs the [Python setup](../README.md#setup). It checks all
  nine Studio examples against the original server code. Activate the virtual
  environment first or set `PYTHON` to its interpreter. Numerical tolerance is
  1e-9. For custom cyclic layouts, a point lying exactly on two triangles or
  equal-length walls can have more than one valid choice. TypeScript breaks ties
  by creation order; Python set iteration can give a different choice.
- The five JSON gallery templates are imported directly. To refresh the three
  [OBJ-derived plans](../web/benchmark-plans.json) after changing the benchmark
  inputs, run this from the root with the Python environment active:

  ```sh
  python - <<'PY'
  import json
  from pathlib import Path
  from u_studio import example
  rows = [json.dumps(example(i), separators=(',', ':')) for i in range(3)]
  Path('web/benchmark-plans.json').write_text('[\n  ' + ',\n  '.join(rows) + '\n]\n')
  PY
  ```

- To rebuild **only when changing CDT or its binding**, use Zig 0.14.1 on `PATH`:

  ```sh
  git submodule update --init PythonCDT
  git -C PythonCDT submodule update --init CDT
  ./web/build-cdt.sh
  npm run build
  npm run test:parity
  ```

  The [binding](../web/cdt.cpp) uses the pinned CDT headers, double precision and
  input vertex order. Distribute the [source notice](../web/public/CDT-NOTICE.txt)
  and [MPL 2.0 license](../web/public/CDT-LICENSE.txt) with the module. Vite copies
  them into the site. Update the source revision in the notice when upgrading.
