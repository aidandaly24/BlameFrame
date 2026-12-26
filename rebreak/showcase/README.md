# Checkout run

These are files from the [live GitHub Actions run](https://github.com/aidandaly24/Rebreak/actions/runs/51994774015). The example shop and old test are synthetic. The session was recorded by a script using Playwright CLI. The pictures are browser captures.

- [Session](session.ts) and [generated spec](regression.spec.ts)
- [Original test](../example/visibility.spec.ts) and [its results](original.json)
- [New test results and reduction trials](evidence.json)
- [Before](before.png) and [after](after.png) the fix
- [Price crop before](before-target.png) and [after](after-target.png)
- [Desktop report](preview.png) and [mobile report](mobile.png)
- [Interactive report](report.html) for offline use. Download the HTML and open it to replay the reduction and inspect the test.
- [MP4](rebreak.mp4) and [GIF](rebreak.gif). The film animates the recorded actions and uses screenshots from the final replay. Its timing is edited for readability.

The JSON keeps the run's original paths and temporary loopback ports. The [full CI artifact](https://github.com/aidandaly24/Rebreak/actions/runs/51994774015/artifacts/17930302979) (14-day retention) includes Playwright's failure attachments. The example can be regenerated with `npm run demo` in a clone with Git history.
