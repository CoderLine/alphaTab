# alphaTab Website and Documentation

![alphaTab](https://raw.githubusercontent.com/CoderLine/alphaTab/develop/img/banner.png)

The source of <https://www.alphatab.net/>, built with <img alt="Docusaurus" src="https://docusaurus.io/img/docusaurus.svg" width="16" /> [Docusaurus](https://docusaurus.io/). It is the `website/` workspace of the alphaTab monorepo.

## Local workflow

Run everything from the repository root. The site builds against the local `@coderline/*` packages, so build them once, and again after changing their source:

```bash
npm install
npm run build-web
npm run build-language-server
npm run build-monaco
npm run build-react
```

Then start the dev server on `http://localhost:3000`:

```bash
npm run dev-website
```

`npm run build-website` runs the production build into `website/build/`, including the broken-link check.

Inside `website/`, `npm run typecheck`, `npm run lint` and `npm test` check the site code.

## Deployment

[`~publish_website.yml`](../.github/workflows/~publish_website.yml) builds and deploys the site: the nightly `Publish` workflow deploys the `next` channel (<https://next.alphatab.net>), the `Release` workflow the `stable` channel (<https://alphatab.net>).

Every deploy uploads a complete release via SFTP into its own folder. Uploading [`deployment/.htaccess`](./deployment/.htaccess) with the name of that release then switches the site in one atomic step. A cron job on the server keeps the newest 3 releases. Assets missing in the current release are served from the previous one, so browser tabs that are still open keep working. To go back to an older release, put its folder name into the `.htaccess` on the server.

The job uses the GitHub environment `website-next` or `website-stable` with the secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_PASSWORD` and `DEPLOY_KNOWN_HOSTS`.

A stable release needs two approvals of `website-stable`: the first starts the build and is given once the staged npm packages are promoted, the second starts the deploy.

## Generated reference docs

The API, settings and type reference pages, the reference tables, the alphaTex metadata partials and `src/css/highlight.scss` are generated from alphaTab's JSDoc by `npm run generate-alphatabdoc` and are not committed. `npm run build` and `npm start` run the generator first; `npx docusaurus start` does not and fails with a hint to run it.

To change a generated page, edit the JSDoc in `packages/alphatab/src`, or the hand-written `_<member>.mdx` partial next to the generated page.
