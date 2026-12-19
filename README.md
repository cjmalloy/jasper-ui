# Jasper-UI
Reference client for Jasper KM.

[![Build & Test](https://github.com/cjmalloy/jasper-ui/actions/workflows/test.yml/badge.svg)](https://cjmalloy.github.io/jasper-ui/reports/latest-vitest)
[![Coverage](https://img.shields.io/endpoint?url=https://cjmalloy.github.io/jasper-ui/reports/latest-coverage/badge.json)](https://cjmalloy.github.io/jasper-ui/reports/latest-coverage/)
[![Playwright](https://github.com/cjmalloy/jasper-ui/actions/workflows/playwright.yml/badge.svg)](https://cjmalloy.github.io/jasper-ui/reports/latest-playwright)
[![Dependabot](https://img.shields.io/endpoint?url=https://cjmalloy.github.io/jasper-ui/reports/dependabot-badge.json)](https://github.com/cjmalloy/jasper-ui/security/dependabot)
[![Artifact Hub](https://img.shields.io/endpoint?url=https://artifacthub.io/badge/repository/jasper-ui)](https://artifacthub.io/packages/helm/jasper/jasper-ui)

Jasper-UI is the reference client for the
[Jasper Knowledge Management Server](https://github.com/cjmalloy/jasper)

## Quickstart
To start the server, client and database with a single admin user, run
the [quickstart](https://github.com/cjmalloy/jasper-ui/blob/master/quickstart/docker-compose.yaml)
docker compose file.

## Knowledge Management Client
As the reference client for the jasper protocol this project is designed to expose all
features of the jasper protocol with a user experience supporting devs and power users.

This client allows you to expressively annotate links with tags and your own ontology.
It can be left unmodded to act as a general purpose database or admin tool.
With modding single purpose UIs can be derived for prototyping, one-off use, or micro-frontends.
Modding can also augment existing general purpose functionality. See `src/app/mods` for bundled mods.
Other mod distributions may be compatible with this client or require a different client.
The same network can be used by multiple clients and unsupported features are silently ignored.

General Purpose Usage:
* RSS Reader
* AI Chat
* Bulletin Board
* Discussion Forum
* Wiki / Knowledge Base
* Business Workflow Automation
* Continuous Offsite Backups

## Features

### Text Editor
Markdown editor with support for rendering both markdown and HTML.
* Use `#tag` to create a tag link. Add a space for the usual markdown H1 "# Title".
* Use `[1]` or `[[1]]` to reference existing sources. The number will be the 1-based index of the source.
* Use `[alt1]` or `[[alt1]]` to reference alternate URLs. Use `[alt1](url)` to add an alternate URL. The
  number will be the 1-based index of the alternate URLs.
* Using `+user/charlie` with the inbox plugin installed will add `plugin/inbox/user/charlie`
  to the tags. Use `#+user/charlie` instead to simply link to the user without notifying them.
* Use `^` to create superscripts. Use in combination with source references for standard reference style such
  as `^[1]` or `^[[1]]`.
* Any links to a ref or tag will render a toggle button to expand inline (any link that starts
  with `/ref/` or `/tag/`, with or without the server host and base path).
* Links of the form `![=](www.example.com)` will add a ref entry inline.
* Links of the form `![](www.example.com)` will embed the contents of the Ref if it exists, or attempt to embed
  the url directly if it is an image, audio, video, or embeddable sites.
* Links of the form `![+](www.example.com)` will add a toggle button that will expand to show the contents
  of the Ref if it exists, or attempt to show the content directly if it is an image, audio, video, and embeddable
  sites.
* Links of the form `![](/tag/query)` will add results of a tag query inline.


### Tag Query Page
* Perform any tag query while performing a full text search and multi-column sort
* Displays title from tag Ext if present
* Displays sidebar markdown from tag Ext if present
* Displays pinned Refs from tag Ext if present
* Adds Modmail button that sends a DM to `plugin/inbox/tag`


### Mods
1. **Root Mod:**
   1. **Pinned links:** Display these links at the top of this tag's page.
   2. **Sidebar:** (optional) Custom markdown content for the sidebar. LaTeX and emojis are
   supported if plugins are installed.
   3. **Themes:** (optional) Set a custom theme for a tag page. Will remain active until a
   different tag page is visited.
2. **User:** (matches `user/`) Store user generated data:
   1. Inbox: last notified time (for use with the inbox plugin)
   2. Subscriptions: List of tags to show on your home page
   3. Themes: (optional) Override the theme for the entire site. Will cause custom tag themes to be ignored.
3. **Home Page:** Enables a home page where you can subscribe to various tags or queries and
see them on a personalized dashboard.
4. **Inbox:** Enables notifications when installed. You receive a notification when someone posts a
response to yours. Activates the envelope icon button in the settings area of the client.
Requires the inbox field in the user template. When posting a response the client will add (for
example with `+user/charlie`) `plugin/inbox/user/charlie` to the tags. This will cause it to show up
in `+user/charlie`'s notifications. Users also receive notifications for all tags they have write
access to (tag modmail). This tag is also the convention by which you may address a Ref "To:"
another user. Also includes an outbox plugin for remote notifications and a DM template for
private direct messages.
5. **Comment:** Enables comments and comment threads when installed. Allows sorting Refs by number
of comments. Comments are created with `plugin/comment` and `internal` tags. (the `internal` tag
prevents the comment from showing up on `@*`). Adds a deleted field to the ref to mark the
comment as deleted. This is used to prevent breaking a comment thread by actually removing a
node when a comment is deleted.
6. **Thread:** Merges similar Refs tagged `plugin/thread` into discussion threads.
7. **Delete Notice:** Marks Refs as deleted without actually removing them, preserving comment
thread structure.
8. **Thumbnail:** Enables the Ref thumbnail when installed. When a Ref is tagged `plugin/thumbnail`,
the Ref has an image that can be used as a thumbnail. Adds optional url, width, height, and time
fields to the Ref. If the url field is not specified, the url of the Ref will be the image
thumbnail.
9. **LaTeX:** Enables KaTeX processing on the Ref comment markdown. Use `$` for inline math
and `$$` for block math. KaTeX support for sidebar content is always enabled if this plugin
is installed. Does not add data to a Ref.
10. **Code:** Edit and view code with syntax highlighting using the Monaco editor (the same
editor as VS Code), supporting multiple programming languages.
11. **QR:** Enables the QR embed when installed. When the `plugin/qr` is applied to a Ref, the Ref has
a URL to be converted into a QR code. The QR code is shown when the embed toggle is pressed. Adds
optional URL field to the Ref to use for the QR code, if this is unspecified the URL of the Ref
will be used.
12. **Embed:** Enables the iframe embed when installed. When the `plugin/embed` is applied to a Ref,
the Ref has a URL that can be used in an iframe. The iframe is shown when the embed toggle is
pressed. Adds optional URL field to the Ref to use for the iframe, if this is unspecified the
URL of the Ref will be used. Will check [public oembed servers](https://oembed.com/providers.json)
by default.
14. **Audio:** Enables the audio embed when installed. When the `plugin/audio` is applied to a Ref,
the Ref has a URL that points to an audio file. The audio player is shown when the embed toggle
is pressed. Adds optional URL field to the Ref to use for the audio file, if this is unspecified
the URL of the Ref will be used. This plugin will be suggested when
you submit a link ending in an audio file extension.
15. **Video:** Enables the video embed when installed. When the `plugin/video` is applied to a Ref,
the Ref has a URL that points to a video file. The video player is shown when the embed toggle
is pressed. Adds optional URL field to the Ref to use for the video file, if this is unspecified
the URL of the Ref will be used. This plugin will be suggested when
you submit a link ending in a video file extension.
16. **Image:** Enables the image embed when installed. When the `plugin/image` is applied to a Ref,
the Ref has a URL that points to an image file. The image is shown when the embed toggle is
pressed. Adds optional URL field to the Ref to use for the image file, if this is unspecified
the URL of the Ref will be used. Also provides an image gallery template with a responsive grid
layout. This plugin will be suggested when you submit a link ending in an image file extension.
17. **PDF:** Adds an action button to open the PDF version of a Ref.
18. **Playlist:** Create a playlist from the list of sources on a Ref.
19. **File:** Allow storing user files on the server using a file cache.
20. **Wiki:** Enables adding Wiki Refs when installed. When creating a wiki the URL will be
`wiki://Page_name`. You can link to a Wiki page using the double `[[bracket syntax]]` in all
markdown fields. Does not add data to the Ref.
21. **Blog:** View and organize collections of blog posts with tag-based filtering,
title/body formatting, and inline comments and replies.
22. **Chat:** Real-time chat rooms where multiple users can message each other. Includes chatroom
embeds, a user lobby for tracking online users, and optional video call support.
23. **Kanban:** Organize tasks on a visual board with customizable columns (To Do, In Progress,
Done), swim lanes (by team or owner), and priority badges with drag-and-drop between lanes.
24. **Lens:** Embed query results as visual cards in a grid layout. Can be used to display
related content directly inside a Ref.
25. **Person:** Adds filtering and stylizing to support people-oriented content semantics.
26. **Repost:** Re-submit a URL which has already been submitted by another user. The first
source of this Ref is the URL to be reposted.
27. **Hide:** Mark Refs as hidden for the current user.
28. **Save:** Save Refs to a personal list for the current user.
29. **Mark as Read:** Track read status for Refs across multiple sessions.
30. **AI:** Send Refs to an AI for responses, including images, audio, video, and PDFs.
Includes support for DALL·E and Neo Banana image generation, a Navi chat assistant,
automatic summarization, and translation. Configurable LLM settings with optional web search
context. In **Settings → Setup → config**, edit a mod's admin settings alongside its default
values. Navi merges `plugin/llm` defaults, the admin-only `plugin/delta/ai/navi.config.llm`
overrides, and the Ref's `plugin/llm` settings in that order. Navi and AI prompts with explicit permissions
can call Jasper under `/api/v1/` and `/pub/api/v1/`. Writes under `/api/v1/` send a
matching CSRF cookie and header, since the script is not a browser.
The `jasper_docs` tool returns condensed YAML docs for those endpoints, inlined in `tools.ts`.
By default tools have the access of an anonymous request, so the server's
`JASPER_DEFAULT_ROLE` and default access lists are the floor for every tool call; the
development Compose files set `ROLE_ADMIN` and should not be used with tools. Set `role`, `read`, `write`, `tagRead`, and `tagWrite`
for restricted grants capped at the author's permissions. Only the AI and Navi admin forms
control the `User-Tag` sent to Jasper. **Inherit user tag** (`inheritUserTag`) lets the AI
act on the author's behalf with all of the author's permissions. Turn it off to select a fixed
`+user/...` or `_user/...` account (`aiUserTag`) instead. Jasper grants the full permissions
of the selected account, and permission requests are disabled. Since anyone who can add
the author's user tag to a Ref can prompt as that author, only inherit the user tag when user tags
are not shared. Leave both options unset to use restricted grants.
Use a least-privileged account: tool results are sent to the provider and can appear in replies.
Extra Refs and Exts returned in the AI bundle are saved through the same
capped `jasper` tool, and failures are attached as logs.
The model can call `request_auth` before making a Jasper call or after a denial.
Denied calls return the error and suggested permissions, but the model decides
which permissions to request, if any. Only `request_auth`
adds `plugin/llm/request` to the original prompt; it never grants access. In the plugin UI
on that prompt, the author can choose **OK** to merge the listed permissions into the Ref's `plugin/llm`
settings or **Cancel** to dismiss the request without changing permissions. Set
`plugin/llm.config.askPermission` to `false` to return only the error and disable `request_auth`.
Stored Responses conversations resume from the private `_plugin/ai` on the parent reply
only when the author, AI configuration, and permission scope match.
31. **Delta:** Apply server-side scripts to transform Refs. Includes a scheduler for running
scripts on configurable intervals.
32. **RSS/Atom Feed:** Import entries from an RSS or Atom feed. The feed will be scraped on an
interval you specify.
33. **Remote Origin:** Replicate a remote Jasper instance. The remote origin will be scraped
on an interval you specify. If the remote is also set up to replicate from this instance, you
may communicate with remote users. Supports push and pull modes, plus optional SSH tunnels.
34. **Scrape:** Configure CSS selectors for scraping websites.
35. **Email:** Render e-mail specific formatting in Refs.
36. **Cache:** Cache remote resources locally. Includes recycle bin support: if you delete a Ref
its cached file will not be removed from storage right away, and restoring the Ref before the
cache is cleared also recovers the cached file.
37. **YT-DLP:** Download and cache videos using YT-DLP.
38. **MarkItDown:** Convert documents to Markdown using Microsoft MarkItDown. Supports PDF,
Word, Excel, PowerPoint, images (with OCR), audio (transcription), HTML, and more.
39. **HTML to Markdown:** Add a button to the editor to convert HTML content into Markdown.
40. **Mod Store:** Install and share mods with other users.
41. **Mod Tools:** Moderate content with approval workflows, NSFW tagging, and user reporting.
Adds a modlist tab to the inbox for reviewing unmoderated posts.
42. **Themes:** Add custom themes to the global theme list. Includes Terminal and Night themes.
43. **Fullscreen:** Fullscreen the viewer when an embed is shown.
44. **Seamless:** Remove the white border from the comment markdown for a cleaner display.
45. **GDPR:** Activates a GDPR-compliant cookie consent banner.
46. **Chess:** Play chess games with move tracking, board flip, and an AI opponent. Includes an
integrated chatroom for game commentary.
47. **Backgammon:** Play backgammon with piece dragging, dice rolling, game replay controls, and
customizable player names.
48. **JezzBall:** Play a faithful remake of the classic JezzBall game with level progression,
saved games, and score tracking.
49. **Help Popups:** Enable contextual help popups that guide users through different parts of
the application.
50. **Map:** View Refs on an interactive map. Includes GeoJSON and GeoPackage support for point,
line, polygon, and multi-geometry data. Addresses can be searched with OpenStreetMap (Nominatim),
Photon, or Google Maps geocoding. A self-hosted Photon URL must be added to `CSP_CONNECT_SRC`.
51. **Drafts:** Save edits to a Ref before publishing, then commit or revert them later.
52. **Duration:** Store media duration metadata in a tag and display it in the Ref info area.
53. **Grid:** View query results in a configurable multi-column grid.
54. **Guitar Tab:** Display plain text tablature for guitar, bass, drums or any number of strings, and chord sheets.
Whitespace alignment is kept and bars reflow to fit the screen, repeating the string names on
each row. Chord lines above and lyrics or other annotations below a staff stay aligned with it.
Chord sheets are supported too: chords stay above their lyrics as lines reflow, and section
headers, chord fingerings and lines wrapped by copy and paste are recognized. Prints cleanly.

### Mod Libraries
Mods can share libraries without patching the client. Bundled libraries are loaded on demand from
the client's own lazy chunks: `d3`, `hls.js`, `jsqr`, `jszip`, `katex`, `luxon`, `prismjs` and `xlsx`.
Mods can also load their own scripts from a Ref (fetched through the API proxy, so no CSP changes are
needed) or from a URL (which must be allowed by `CSP_CONNECT_SRC`). Scripts are run as CommonJS, where
`require()` resolves libraries that have already loaded. A `name` can only be registered once, and
bundled names cannot be replaced. Names cannot include a version (ex. `d3@7`).

```js
const d3 = await jasper.lib('d3@7'); // optional major version check
const lodash = await jasper.lib({ ref: 'cache:...', integrity: 'sha384-...', name: 'lodash' });
const chart = await jasper.lib([{ url: 'https://example.com/chart.js' }, { ref: 'cache:...' }]); // fallbacks
jasper.libSync('d3'); // undefined if not loaded yet
jasper.libs(); // { d3: '7.9.2', ... }
```

In Handlebars templates, `{{lib 'name'}}` starts loading a library and returns a
stand-in that forwards to it once loaded. Use it inside `{{defer}}`, which waits for loading
libraries. To use a library synchronously, list it in the Plugin or Template `config.libs` to load it
before snippets run:

```json
{ "libs": ["d3@7", { "ref": "cache:...", "integrity": "sha384-...", "name": "lodash" }] }
```

### Mod API
Mod scripts can use the `window.jasper` global, which is set before mods load:

| Field     | Description                                                                                         |
|-----------|-----------------------------------------------------------------------------------------------------|
| `lib`     | Load shared libraries (see [Mod Libraries](#mod-libraries)).                                        |
| `libSync` | Get a library that has already loaded, or `undefined`.                                              |
| `libs`    | Versions of the loaded libraries, by name.                                                          |
| `config`  | Client config, such as the `api` URL.                                                               |
| `store`   | App state as Angular signals, such as `store.account` and `store.origins`.                          |
| `bus`     | Fire app events.                                                                                    |
| `actions` | UI operations which fire events and refresh views, such as `event`, `tag`, `respond` and `download`. |
| `api`     | Raw server API: `refs`, `exts`, `users`, `plugins`, `templates`, `tagging`, `fn`, `origins`, `proxy`, `graph`, `backups` and `profiles`. |

Prefer `actions` so the UI stays up to date. Use `api` for anything else. Its requests go through the
client, so auth and CSRF are handled. Methods return RxJS Observables. In plugin UI templates, use the
template's own `actions` instead, which is bound to the Ref and stays local in editor previews:

```js
const thumbnail = ref => jasper.actions.tag('plugin/thumbnail', ref);
jasper.api.refs.page({ query: 'science', size: 5 }).subscribe(page => console.log(page.content));
jasper.api.fn.run('fn/hello', { method: 'POST', body: { name: 'world' } }).subscribe(console.log);
```

App events are dispatched on `window` as `CustomEvent`s, with the event in `detail`. Event actions
and `jasper.bus.fire()` dispatch the same events. Call `preventDefault()` to handle an event yourself:

```js
addEventListener('my-mod/hello', ({ detail: { ref, user } }) => console.log(ref?.url || user?.tag));
jasper.bus.fire('my-mod/hello', { url: 'https://example.com' });
```

Events named `<method>:fn/<path>`, such as `post:fn/hello`, also call the `fn/<path>` server
function. The function is skipped if a listener calls `preventDefault()`.

### Entity Actions
Plugin and Template `actions` are shown on Refs by default. Set `type` to `ext`, `user`, `plugin` or
`template` to show the action on that entity instead. Add one action for each type to show it on.
Event, response, emit and download actions support types; tag actions only apply to Refs.

* **Event:** fires the event with the entity in `detail` under its type, such as `detail.user`.
  `<method>:fn/<path>` events send it to the server function in the `type`, `tag` and `tagOrigin`
  query params (Refs use `url` and `refOrigin`).
* **Response:** responds to the `tag:/<tag>` URL of the entity, such as `tag:/+user/bob`.
* **Emit** and **download:** the Handlebars template is given the entity instead of a Ref.

```json
{ "actions": [{ "type": "user", "event": "post:fn/invite", "label": "invite", "global": true }] }
```

## Coming Soon
1. **Voting:** Enables voting and sorting by vote when installed. Requires additions to the user
template to hold votes. This adds two new sort fields to the UI: Top and Hot. Top sorts by vote
total, and Hot applies an exponential time decay when sorting. If the inbox plugin is enabled
there is a tab on the index page to view the refs you voted on. Can be configured to allow
positive or both positive and negative votes. Does not add data to a Ref.
2. **Graph:** Create and visualize relationship graphs to show connections and hierarchies
between items.
3. **Folder:** Desktop-like file browser interface where you can arrange files and subfolders
freely on a canvas with drag-and-drop positioning.
4. **Notebook:** Keep private notes in a notebook with column layouts and priority badges
(Reminder, Important).
5. **Work Queue:** Manage workflows with task assignment, tracking, and invoicing. Includes
invoice support for paying workers with QR invoices and workflow status tracking (rejected,
disputed, paid).
6. **To Do List:** Create and manage to-do lists with checkable items.
7. **Table:** Create and edit spreadsheet-style tables with CSV data in Refs.
8. **Poll:** Create multiple-choice polls and view results. Voting is done by adding a Ref
response for each poll option.
9. **HTML Editor:** Format Ref comments as HTML instead of Markdown.
10. **Chart:** Render tabular data as a graph in the embed viewer. When the `plugin/chart` is
applied to a Ref, add fields to define the chart type, labels, and data location. Adds an
optional field to the Ref to use for the tabular data, if this is unspecified the URL of the
Ref will be used to point to a TSV file.
11. **Analytics:** Enables engagement tracking when installed. Reports links clicked, Refs expanded,
Ref action taken, Refs viewed, and queries searched. Adds data to the Ref to override analytic
tracking for that ref.
12. **Clipboard:** Manage in-browser clipboard bubbles for copied Refs, tags, queries, bookmarks,
and local-only images.

## Deployment
Jasper-UI is available in the following distributions:
 - [Docker image](https://github.com/users/cjmalloy/packages/container/package/jasper-ui) 
 - [Helm chart](https://artifacthub.io/packages/helm/jasper/jasper-ui)
 - [Zip](https://github.com/cjmalloy/jasper-ui/releases/latest)

Config settings are loaded at runtime from assets/config.json. When using a docker image, a config
file will be generated from environment variables:

| Config field     | Docker Env               | Description                                                                                       | Example Value                                                                                           |
|------------------|--------------------------|---------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------|
| `title`          | `JASPER_TITLE`           | Name to display in the title bar.                                                                 | `Jasper`                                                                                                |
| `version`        | `JASPER_VERSION`         | Version string to display as a tooltip in the footer.                                             | `v1.0.0`                                                                                                |
| `api`            | `JASPER_API`             | URL of the API server (no trailing slash)                                                         | `//jasperkm.info`                                                                                       |
|                  | `JASPER_API_PROXY`       | Backend host to proxy on `/api`. Sets `JASPER_API` to `.`. The `Authorization` header is forwarded unchanged. | `http://web:80`                                                                                         |
|                  | `JASPER_PROXY_USER_TAG`  | Value for the `User-Tag` header sent to `JASPER_API_PROXY`. Blank (default) strips it.            |                                                                                                         |
|                  | `JASPER_PROXY_USER_ROLE` | Value for the `User-Role` header sent to `JASPER_API_PROXY`. Blank (default) strips it.           |                                                                                                         |
|                  | `JASPER_PROXY_READ_ACCESS` | Value for the `Read-Access` header sent to `JASPER_API_PROXY`. Blank (default) strips it.         |                                                                                                         |
|                  | `JASPER_PROXY_WRITE_ACCESS` | Value for the `Write-Access` header sent to `JASPER_API_PROXY`. Blank (default) strips it.        |                                                                                                         |
|                  | `JASPER_PROXY_TAG_READ_ACCESS` | Value for the `Tag-Read-Access` header sent to `JASPER_API_PROXY`. Blank (default) strips it.     |                                                                                                         |
|                  | `JASPER_PROXY_TAG_WRITE_ACCESS` | Value for the `Tag-Write-Access` header sent to `JASPER_API_PROXY`. Blank (default) strips it.    |                                                                                                         |
| `logout`         | `JASPER_LOGOUT`          | Optional URL to log out.                                                                          | `//jasperkm.info/oauth2/sign_out?rd=https%3A%2F%2Fauth.jasperkm.info%2Fauthn%2Fauthentication%2Flogout` |
| `login`          | `JASPER_LOGIN`           | Optional URL to log in. A redirect (`?rd=`) will be appended with the current page.               | `//jasperkm.info/oauth2/sign_in`                                                                        |
| `signup`         | `JASPER_SIGNUP`          | Optional URL to sign up.                                                                          | `https://auth.jasperkm.info/authn/registration/form`                                                    |
| `scim`           | `JASPER_SCIM`            | Enable SCIM user management interface.                                                            | `false`                                                                                                 |
| `websockets`     | `JASPER_WEBSOCKETS`      | Enable websocket STOMP connections.                                                               | `false`                                                                                                 |
| `support`        | `JASPER_SUPPORT`         | Optional tag to send help requests to.                                                            | `false`                                                                                                 |
| `allowedSchemes` | `JASPER_ALLOWED_SCHEMES` | Allow clickable links for certain schemas.                                                        | `["http:", "https:", "ftp:", "tel:", "mailto:"]`                                                        |
| `modSeals`       | `JASPER_MOD_SEALS`       | Seals which may only be added via ROLE_MOD or above.                                              | `["seal", "_seal", "+seal", "_moderated"]`                                                              |
| `editorSeals`    | `JASPER_EDITOR_SEALS`    | Seals which may only be added via ROLE_EDITOR or above.                                           | `["plugin/qc"]`                                                                                         |
| `maxPlugins`     | `JASPER_MAX_PLUGINS`     | Maximum number of plugins to load before giving up and writing an error to the console.           | `1000`                                                                                                  |
| `maxTemplates`   | `JASPER_MAX_TEMPLATES`   | Maximum number of templates to load before giving up and writing an error to the console.         | `1000`                                                                                                  |
| `maxOrigins`     | `JASPER_MAX_ORIGINS`     | Maximum number of origins to load before giving up and writing an error to the console.           | `1000`                                                                                                  |
| `maxEmbedNesting` | `JASPER_MAX_EMBED`      | Maximum nested embed depth.                                                                       | `3`                                                                                                     |
| `fetchBatch`     | `JASPER_FETCH_BATCH`     | Batch size for fetching plugins, templates, and origins.                                          | `50`                                                                                                    |
| `token`          | `JASPER_TOKEN`           | Set client bearer token.                                                                          |                                                                                                         |
| `prefetch`       | `JASPER_PREFETCH`        | Prefetch proxied urls. Needed when not using cookies as image requests will not be authenticated. | `false`                                                                                                 |
| `pwa`            | `JASPER_PWA`             | Enable the progressive web app service worker and manifest.                                       | `false`                                                                                                 |
| `installDefaults` | `JASPER_INSTALL_DEFAULTS` | Install the default mods the first time an admin loads an empty origin. Defaults to `true`.     | `false`                                                                                                 |
|                  | `BASE_HREF`              | Set the base href for the SPA.                                                                    | `/j/`                                                                                                   |
|                  | `JASPER_LOCALE`          | One of 'en', or 'ja'. Default is 'en'.                                                            | `ja'`                                                                                                   |
|                  | `CSP_DEFAULT_SRC`        | Additional URLS to add to the default content security policy.                                    | `https://accounts.google.com https://www.googleapis.com`                                                |
|                  | `CSP_SCRIPT_SRC`         | Additional URLS to add to the script-src content security policy.                                 |                                                                                                         |
|                  | `CSP_STYLE_SRC`          | Additional URLS to add to the style-src content security policy.                                  |                                                                                                         |
|                  | `CSP_CONNECT_SRC`        | Additional URLS to add to the connect-src content security policy.                                |                                                                                                         |
|                  | `CSP_FONT_SRC`           | Additional URLS to add to the font-src content security policy.                                   |                                                                                                         |
|                  | `CSP_IMG_SRC`            | Additional URLS to add to the img-src content security policy.                                    |                                                                                                         |

## Developing
This project was generated with [Angular CLI](https://github.com/angular/angular-cli) version 13.3.0.

### Development server

Run `ng serve` for a dev server. Navigate to `http://localhost:4200/`. The
application will automatically reload if you change any of the source files.

### Code scaffolding

Run `ng generate component component-name` to generate a new component.
You can also use
`ng generate directive|pipe|service|class|guard|interface|enum|module`.

### Localizing

To update the localization file after new text is added run
`ng extract-i18n --output-path src/locale`.
Run
`xmlstarlet ed -N x="urn:oasis:names:tc:xliff:document:1.2" -d "//x:context-group" src/locale/messages.xlf > src/locale/messages.<locale here>.xlf`
to generate a new translation file. Then add it to the `locales` array in `angular.json`.

### Build

Run `ng build` to build the project. The build artifacts will be stored in the
`dist/` directory.

### Running unit tests

Run `ng test` to execute the unit tests via [Vitest](https://vitest.dev/).

### Running end-to-end tests

Run `ng e2e` to execute the end-to-end tests via a platform of your choice. To
use this command, you need to first add a package that implements end-to-end
testing capabilities.

### Further help

To get more help on the Angular CLI use `ng help` or go check out the
[Angular CLI Overview and Command Reference](https://angular.io/cli) page.
