# Changelog

## 1.0.0 (2026-12-14)


### ⚠ BREAKING CHANGES

* start a pomodoro on the current project with /pomodoro <intention> ([#40](https://github.com/plumarius/remex/issues/40))
* reject spaces in project names ([#28](https://github.com/plumarius/remex/issues/28))
* group the config file by feature ([#27](https://github.com/plumarius/remex/issues/27))

### Features

* /pomodoro with no intention works on the next step of Now ([#66](https://github.com/plumarius/remex/issues/66)) ([e41a804](https://github.com/plumarius/remex/commit/e41a8049e9f9dcb6347887c7e21144a257713e71))
* /week shows what you finished in the last 7 days ([#70](https://github.com/plumarius/remex/issues/70)) ([399fbfb](https://github.com/plumarius/remex/commit/399fbfb675104ed2b35a68fc6c1f4d04481e458d))
* a shorter opening that proposes one task sized to your time ([#67](https://github.com/plumarius/remex/issues/67)) ([32fe36b](https://github.com/plumarius/remex/commit/32fe36bb1348f9bb34ea52c1b3d46e7c4814da9b))
* after days away, the opening says what moved while you were gone ([#74](https://github.com/plumarius/remex/issues/74)) ([a52d92b](https://github.com/plumarius/remex/commit/a52d92bc710e88f2a18aeabc76ff33e389c21a85))
* bring back sent lines with Up and Down in the input ([#24](https://github.com/plumarius/remex/issues/24)) ([3aa320e](https://github.com/plumarius/remex/commit/3aa320e3a0e4c96b677a4a7a7582f5da260644ac))
* close the day with a summary ([#19](https://github.com/plumarius/remex/issues/19)) ([116a6bf](https://github.com/plumarius/remex/commit/116a6bf9263d3c2ea493d3f40e1b8ae652a17dbe))
* close the day with one question ([#68](https://github.com/plumarius/remex/issues/68)) ([650d5f5](https://github.com/plumarius/remex/commit/650d5f55bc5740382a2fb8bf0dc8b0e65a2c321f))
* complete commands and project names with Tab ([#29](https://github.com/plumarius/remex/issues/29)) ([9dcaf11](https://github.com/plumarius/remex/commit/9dcaf111483e75566d6a34fba1bdbfcdaca549e1))
* define where a project is going with the coach ([#16](https://github.com/plumarius/remex/issues/16)) ([40cf3c8](https://github.com/plumarius/remex/commit/40cf3c86caa074cc25fb91d5e2d0846999e5c09e))
* give the coach the open issues of the milestone in the opening ([#45](https://github.com/plumarius/remex/issues/45)) ([d73a699](https://github.com/plumarius/remex/commit/d73a699990d8b6023b991f44c79b7bfa8f3941db))
* group the config file by feature ([#27](https://github.com/plumarius/remex/issues/27)) ([1ef8a45](https://github.com/plumarius/remex/commit/1ef8a459fd716767c548c0258d6504938cbf723d))
* keep one thing in Now, with its done criteria and next step ([#65](https://github.com/plumarius/remex/issues/65)) ([3d8ce7a](https://github.com/plumarius/remex/commit/3d8ce7accff54e8bdaad3f784cdcd9decbf3d367))
* list the projects of config.json in the sidebar ([#12](https://github.com/plumarius/remex/issues/12)) ([188298b](https://github.com/plumarius/remex/commit/188298b3c0aa8a2042d659d535a6dbfd4f8fbed7))
* notify when a pomodoro or a break ends ([#18](https://github.com/plumarius/remex/issues/18)) ([c6264eb](https://github.com/plumarius/remex/commit/c6264eb0c5e0c0c6cd957c28ad03543b17f44afc))
* offer to close a day that was left open ([#20](https://github.com/plumarius/remex/issues/20)) ([dc32e1f](https://github.com/plumarius/remex/commit/dc32e1fc3db268b253309981b1b6ee69f26cfd45))
* open remex and see the chat screen ([#11](https://github.com/plumarius/remex/issues/11)) ([42c2a24](https://github.com/plumarius/remex/commit/42c2a240b4c3cd68ec793a47df4e7ea93f3dcaef))
* run a pomodoro with an intention ([#17](https://github.com/plumarius/remex/issues/17)) ([5b2e6b2](https://github.com/plumarius/remex/commit/5b2e6b28642af1cb96a45dff44838c56dacb04de))
* select the current project with a click or /project ([#39](https://github.com/plumarius/remex/issues/39)) ([8ae822f](https://github.com/plumarius/remex/commit/8ae822fca0835e0c1eb3f94c6eff065496d7c4ea))
* show each project's milestone and last change in the sidebar ([#13](https://github.com/plumarius/remex/issues/13)) ([02953d7](https://github.com/plumarius/remex/commit/02953d7f6485b9ddd46bfb2b5b19ef42998c0485))
* show the coach the focused time of the last 7 days ([#36](https://github.com/plumarius/remex/issues/36)) ([4da97ac](https://github.com/plumarius/remex/commit/4da97acf431b9c471aa0b70485cce0ee7da60f89))
* show the coach's answers with markdown ([#22](https://github.com/plumarius/remex/issues/22)) ([d79eee6](https://github.com/plumarius/remex/commit/d79eee6f2057843eb85541970362f4fd4a12a1f7))
* start a pomodoro on the current project with /pomodoro &lt;intention&gt; ([#40](https://github.com/plumarius/remex/issues/40)) ([9cb7879](https://github.com/plumarius/remex/commit/9cb7879c8306287e5a5e8370501b51a525c388f0))
* talk to the coach ([#14](https://github.com/plumarius/remex/issues/14)) ([dd14212](https://github.com/plumarius/remex/commit/dd142129419b36263be8fd1faaf0ca56b34f37d6))
* tell the coach about local changes not committed or pushed ([#46](https://github.com/plumarius/remex/issues/46)) ([b7fb548](https://github.com/plumarius/remex/commit/b7fb54896bb67ae5e35a1c388df747919ee568ee))
* tell the coach about your open pull requests ([#44](https://github.com/plumarius/remex/issues/44)) ([08fa08c](https://github.com/plumarius/remex/commit/08fa08c5bea7122bde5b19f92834c474e9b1df5a))
* tell the coach when CI on main fails ([#43](https://github.com/plumarius/remex/issues/43)) ([c514bd4](https://github.com/plumarius/remex/commit/c514bd492058e96269904608e5d9543656bea170))
* the coach asks what is stuck when Now stops moving ([#69](https://github.com/plumarius/remex/issues/69)) ([22c0fc7](https://github.com/plumarius/remex/commit/22c0fc793192b0fcd2658d52ca2299c24cd0bbcd))
* the coach opens the day with real numbers ([#15](https://github.com/plumarius/remex/issues/15)) ([4eda537](https://github.com/plumarius/remex/commit/4eda537b9f8b622171689ee7d2979c51865a26e7))
* the coach proposes a milestone and you create it with /create ([#62](https://github.com/plumarius/remex/issues/62)) ([a79af07](https://github.com/plumarius/remex/commit/a79af072e00ae527950954b78bb16feaa0d87189))
* the coach proposes issues, in a new or existing milestone ([#63](https://github.com/plumarius/remex/issues/63)) ([5508bbc](https://github.com/plumarius/remex/commit/5508bbcd791d774115facdce10bcccf1b10f2f30))
* the coach reads your own notes in me.md ([#64](https://github.com/plumarius/remex/issues/64)) ([b61e6e2](https://github.com/plumarius/remex/commit/b61e6e2571b63f7595aea31e049bfc99e9ad1955))
* the coach reads your project's code, and folders you add with read ([#61](https://github.com/plumarius/remex/issues/61)) ([7170a89](https://github.com/plumarius/remex/commit/7170a8944eaddc4aac249dfd2ed2a84897c363cd))
* the coach suggests what to do first ([#47](https://github.com/plumarius/remex/issues/47)) ([0fc2b05](https://github.com/plumarius/remex/commit/0fc2b0573580774b15c047c7dffadb6878e754eb))
* the opening brings the plan of the day, ordered, before it asks for time ([#73](https://github.com/plumarius/remex/issues/73)) ([171e1bd](https://github.com/plumarius/remex/commit/171e1bd41ad7ad3339436ad2d058eb70e15a4229))
* type several lines in an input under the chat ([#23](https://github.com/plumarius/remex/issues/23)) ([bc76b42](https://github.com/plumarius/remex/commit/bc76b42ef35310dcef562ac45916aa8502f3bab7))


### Bug Fixes

* a scope choice made while defining a destination is saved under Decisions ([#55](https://github.com/plumarius/remex/issues/55)) ([e1dc7c6](https://github.com/plumarius/remex/commit/e1dc7c6ca08ff6e69f5c0538dc8a2daa4fb7086c))
* a yes to the plan of the day also sets the Now it recommends ([#75](https://github.com/plumarius/remex/issues/75)) ([0b103a3](https://github.com/plumarius/remex/commit/0b103a3c3adb5812c765a397a368488405bb4bb3))
* after a switch to a project with no destination, the coach offers to define one ([#53](https://github.com/plumarius/remex/issues/53)) ([59f83ee](https://github.com/plumarius/remex/commit/59f83ee1c282a6bd211b76ebd95d5adf8948a251))
* closing the day keeps the energy you saved in the morning ([#50](https://github.com/plumarius/remex/issues/50)) ([ec1b821](https://github.com/plumarius/remex/commit/ec1b8211324f71530e1113bc106d516b6b25a492))
* put the cursor at the end of a line brought back with Up ([#26](https://github.com/plumarius/remex/issues/26)) ([d509312](https://github.com/plumarius/remex/commit/d509312c3eb384aa4e043efc1cc71b7db270d037))
* reject spaces in project names ([#28](https://github.com/plumarius/remex/issues/28)) ([5b51136](https://github.com/plumarius/remex/commit/5b5113661690407403a956f676fcb67c9ca7a342))
* send a welcome back only when you have been away ([#42](https://github.com/plumarius/remex/issues/42)) ([2db22eb](https://github.com/plumarius/remex/commit/2db22ebe286bc2f8cc9f4147fcd16e684b00f765))
* the close of the day names the merged pull requests ([#48](https://github.com/plumarius/remex/issues/48)) ([bbd211a](https://github.com/plumarius/remex/commit/bbd211af7a8b4883bc8ade8bb072f2ebfc1deb5a))
* the close of the day shows the next step it already knows instead of asking again ([#76](https://github.com/plumarius/remex/issues/76)) ([ecf81b0](https://github.com/plumarius/remex/commit/ecf81b06da229b0c73e64e2afca07044368a3bdc))
* the coach keeps to the current project, unless something is urgent ([#77](https://github.com/plumarius/remex/issues/77)) ([e978918](https://github.com/plumarius/remex/commit/e97891831cacdb6492435b7749776b27d99c49ee))
* the coach no longer calls its own rules your criteria ([#52](https://github.com/plumarius/remex/issues/52)) ([48b6737](https://github.com/plumarius/remex/commit/48b67377253678977ec50b113d18a2ddf18219db))
* the coach recommends one choice when you ask for a recommendation ([#54](https://github.com/plumarius/remex/issues/54)) ([bbcf255](https://github.com/plumarius/remex/commit/bbcf2556438f8acd69177fd4eb65718ca6e8d988))
* the coach saves your energy whenever you say it ([#56](https://github.com/plumarius/remex/issues/56)) ([4dda47a](https://github.com/plumarius/remex/commit/4dda47aa3beeb40bd8f2bf3fc93624c95568dda2))
* the coach uses the names and criteria you gave as yours ([#57](https://github.com/plumarius/remex/issues/57)) ([e3aaca5](https://github.com/plumarius/remex/commit/e3aaca56d86080a9b08eb7066324371d864f445e))
* the saved day file is written in the coach's language ([#49](https://github.com/plumarius/remex/issues/49)) ([855928d](https://github.com/plumarius/remex/commit/855928dda7b8c9e7bd6de55d67e2c4f091e1e44d))
