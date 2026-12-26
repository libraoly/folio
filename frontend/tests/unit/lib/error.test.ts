import { describe, expect, it } from 'vite-plus/test'
import { errorMessage, parseErrorNotice } from '@/lib/error'

describe('error helpers', () => {
  it('trims error messages cleanly', () => {
    expect(errorMessage(new Error('  disk offline  '))).toBe('disk offline')
    expect(errorMessage('plain failure')).toBe('plain failure')
  })

  it('parses single-line errors as persistent by default', () => {
    expect(parseErrorNotice(new Error('sqlite busy'))).toEqual({
      title: 'sqlite busy',
      description: undefined,
      persistent: true,
    })
  })

  it('parses two-line validation errors as non-persistent with title and description', () => {
    expect(
      parseErrorNotice(
        new Error('Cannot add parent folder\n“folio-samples” already includes linked folder “01-lr-ps-png”.'),
      ),
    ).toEqual({
      title: 'Cannot add parent folder',
      description: '“folio-samples” already includes linked folder “01-lr-ps-png”.',
      persistent: false,
    })
  })

  it('allows explicit persistence override', () => {
    expect(
      parseErrorNotice(new Error('Tag already exists\nChoose a different tag name.'), { persistent: true }),
    ).toEqual({
      title: 'Tag already exists',
      description: 'Choose a different tag name.',
      persistent: true,
    })
  })

  it('parses Chinese backend validation errors and uses localized fallback when blank', () => {
    expect(parseErrorNotice(new Error('标签已存在\n请更换一个标签名称。'), { locale: 'zh-CN' })).toEqual({
      title: '标签已存在',
      description: '请更换一个标签名称。',
      persistent: false,
    })
    expect(parseErrorNotice(new Error('   '), { locale: 'zh-CN' })).toEqual({
      title: '无法完成操作',
      description: undefined,
      persistent: true,
    })
  })
})
