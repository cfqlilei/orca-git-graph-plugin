// TC-003 gesture copy (DP-20261201-01): the panel guest denies the async clipboard API, so the
// footer copies through a hidden textarea plus document.execCommand('copy') in the click gesture.
// The document is injected, which keeps the whole write testable without a frame.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { copyText } from '../src/view/clipboard.mjs'

/**
 * Fake document recording the textarea lifecycle: createElement → body.appendChild → select →
 * execCommand → remove.
 * @param {{result?: boolean, throws?: boolean}} options execCommand answer
 */
function fakeDocument(options = {}) {
  const created = []
  const doc = {
    createElement(tag) {
      assert.equal(tag, 'textarea')
      const node = {
        value: '',
        style: {},
        selected: false,
        removed: false,
        focusCount: 0,
        select() {
          this.selected = true
        },
        remove() {
          this.removed = true
        }
      }
      created.push(node)
      return node
    },
    body: {
      appendChild() {}
    },
    execCommand(command) {
      assert.equal(command, 'copy')
      if (options.throws === true) {
        throw new Error('copy denied')
      }
      return options.result !== false
    }
  }
  return { doc, created }
}

test('TC-003-1 正常：execCommand 成功时返回 true，剪贴板收到完整文本且临时节点被移除', () => {
  const { doc, created } = fakeDocument()
  assert.equal(copyText({ document: doc, text: '/work/repo' }), true)
  assert.equal(created.length, 1)
  assert.equal(created[0].value, '/work/repo', 'textarea carries the full text')
  assert.equal(created[0].selected, true, 'textarea is selected before the copy command')
  assert.equal(created[0].removed, true, 'the temporary node is removed')
})

test('TC-003-2 边界：重复调用不残留临时节点', () => {
  const { doc, created } = fakeDocument()
  copyText({ document: doc, text: 'a' })
  copyText({ document: doc, text: 'b' })
  assert.equal(created.length, 2)
  assert.deepEqual(created.map((node) => node.removed), [true, true])
})

test('TC-003-3 异常：execCommand 返回 false 或抛错时返回 false（供视图显示失败反馈）', () => {
  const refused = fakeDocument({ result: false })
  assert.equal(copyText({ document: refused.doc, text: 'a' }), false)
  assert.equal(refused.created[0].removed, true, 'the node is removed on failure')
  const denied = fakeDocument({ throws: true })
  assert.equal(copyText({ document: denied.doc, text: 'a' }), false)
  assert.equal(denied.created[0].removed, true, 'the node is removed when the command throws')
})
