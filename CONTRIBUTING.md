# Guidelines for contributing to alphaTab

I am happy that you are interested in alphaTab and want to contribute by entering bugs, feature requests, asking questions or even contribute code. Please play with the rules. It's not only about what you say, but also how you say it. Playing nice increases the chance of getting features/bugfixes faster :wink: Remember that everything you get here is for free and in the end it's about giving and taking.

## Discussions vs Issues

We consider the issues our concrete work backlog. That means any item there should be on a quality level that it allows working on a topic.
Discussions are more a playground for talking about ideas, features or problems before we actually derive a work item from it.

Here are some guidance which might help you deciding whether to open a issue or a discussion post:

Open a Discussion if:

* You have an idea about a new feature you know alphaTab does not have yet.
* You need support in using alphaTab.
* You are not sure if alphaTab can do something you need it to do.
* AlphaTab does not behave as you would maybe expect it to behave, but you aren't yet sure if alphaTab or your usage is the problem cause.

Open an Issue if:

* You found a very obvious bug that something is not working. You can reproduce the issue and provide us the info how we can also reproduce it.
* You found that something is missing on an existing feature and you want to have it extended.

## When entering an issue

**Please follow the provided templates when entering issues. It is crucial to provide the asked information to reduce the effort on our side to handle all the incoming requests. We see a strong tendency of people not providing the asked information and we need to make multiple rounds to find out first what's happening on their side. It should be possible for every developer to take 2 additional minutes of time to enter issues in a proper structured way and by this reduce a multiple of this time on our side.**

**We will close issues not following the template or clean structure without further discussion.**

Beside that:

* Check if your topic has already been covered. Use the search function and respond to an existing issue instead of opening a new one if you find a match.
* Double check you are using the right template. We get a lot of feature requests or bug reports as via the question template. If something is not yet available or not working, it is very likely not a question but rather a missing feature or misbehavior.

## Contributor License Agreement

Every contribution requires that you agree to the [Contributor License Agreement](./CLA.md).
You do this once per revision of the CLA: when you open a pull request, a bot checks whether
you have signed the current revision and, if not, asks you to post a short sign-off comment.
Signing a new revision also covers your earlier contributions.
Pull requests without a signature are closed after a grace period, like pull requests that
do not follow the template.

The agreement must be accepted by a human. If an AI agent helps you contribute, you are
responsible for what it submits in your name, including accepting the CLA. Read it
yourself and post the comment yourself, or explicitly tell your agent to do it after you have.

## AI-assisted contributions

AI coding assistants (Copilot, Cursor, Claude, Codex, ChatGPT and similar) are
welcome here as tools that help you contribute. Used well, they can be great at
reproducing a bug, drafting a clear description, or writing a first pass of
tests. Used less well, they can produce plausible-sounding content that doesn't
actually match what's happening in your project — which then costs both of us
time in review.

If an AI helped you draft an issue or pull request, please:

- **Focus the description on what you observe, not on the code.** Symptoms, expected
  behavior, reproduction steps, environment info — that's what lets us understand
  and fix the problem. Diffs and "the bug is at line X" claims are usually shallow
  when they come from a source-code scan, and they take our attention away from
  the actual issue.
- **Make sure every value in the bug template comes from your real environment.**
  Please copy actual output from `alphaTab.Environment.printEnvironmentInfo()` or
  debug logs rather than letting the AI guess.
- **Only open a PR against an accepted issue.** alphaTab is a layered engine
  (model, importers, layout, rendering, MIDI, player, platform bindings). A
  symptom in one layer is often a correct consequence of behavior in another,
  so we like to agree on the direction of a fix in an issue first. It saves you
  from writing a patch we later have to ask you to redo.
- **Be able to explain the change in your own words.** If you can, the PR is
  ready. If not, spend a bit more time with it before submitting.
- **Please leave the AI-authored disclosure in.** If any part of the issue or PR
  was drafted by an AI, the mandatory disclosure block from
  [AGENTS.md § Mandatory disclosure](./AGENTS.md#mandatory-disclosure-read-this-first)
  should appear at the top. It contains the token `alphatab-ai-authored-v1` and
  it's how our automation routes AI-assisted submissions to the right review
  checklist. It isn't a mark of shame — it's a trust signal that helps us give
  your submission the review it needs.

The full rules for AI agents themselves live in [AGENTS.md](./AGENTS.md). If
you'd like your AI to follow them, point it at that file before you start.

## Contributing Code

The [docs page for contributing](https://www.alphatab.net/docs/contributing) is a good thing to read for new contributors.
The documentation site lives in [`website/`](./website/); update it in the same pull request as the code it describes.

Code changes can be offered by opening pull requests. To do so, we recommend following workflow:

1. Start with [forking](https://docs.github.com/en/get-started/quickstart/fork-a-repo) this repository.
This way you get a copy of our repository in your account where you can work.
2. Create a new feature branch starting from `develop` on which you add your changes.
We recommend branch names like `feature/<feature-name>` (e.g. feature/alphatex-alternate-endings) or `feature/<issue-number>` (e.g. feature/issue-1234).
3. If you have your changes ready, [open a pull request](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/creating-a-pull-request) against the main repository.
This way you make your changes visible to us. Be sure to fill out the template.
4. When you think your pull request is not yet fully ready, mark it as a [draft pull request](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/proposing-changes-to-your-work-with-pull-requests/about-pull-requests#draft-pull-requests).
5. As soon you think your changes are ready, clear the draft state. This way it should become visible on our side for review.
6. We will then review the code, and ensure that the CI system builds and runs your changes.
7. We might ask for changes to the code style or feature depending to fulfill our guidelines and needs.
8. If everything goes well, we will approve the change and merge it into the product.
9. Once we will release a new version, we will of course mention you als contributor of the particular bugfix or feature ;)

### Changes of the public API

The files in `api/next` list the public API of our packages for web, .NET and Kotlin: every type and member with its
signature. A change of the public API is a change of these files, so every reviewer can see it.

The CI check **Check API** fails if your code and the files differ. Its summary shows the differences for each platform.
If you did not want to change the API, correct your code. Otherwise update the files and commit them with your change.

The easiest way is to take the files of the CI run, so you do not have to build the other platforms. You need the
[GitHub CLI](https://cli.github.com/). The summary of the check shows the command with the right number:

```bash
npm run accept-api -- --run <run id>
```

You can also create the files on your computer. Build the platform first, then list its API:

| Platform | Build | List the API |
|---|---|---|
| Web | `npm run build-web && npm run build-language-server && npm run build-monaco` | `npm run generate-api-web` |
| .NET | `npm run build-csharp` | `npm run generate-api-csharp` |
| Kotlin (JDK 21 or newer) | `npm run build-kotlin` | `npm run generate-api-kotlin` |

```bash
npm run check-api   # shows the changes
npm run accept-api  # updates api/next
```

Both commands only look at the packages you have built, the files of all others stay as they are.

Never edit the files by hand. After a merge conflict in them, take either side and update them again. If you remove a
whole package, delete its file.

If you are new to contributing to Open Source Projects on GitHub you might read through some articles in the web. The principle is usually always very similar, projects just might have different rules to follow.

<https://docs.github.com/en/get-started/quickstart/contributing-to-projects>
<https://opensource.com/article/19/7/create-pull-request-github>
<https://www.freecodecamp.org/news/how-to-make-your-first-pull-request-on-github-3/>
