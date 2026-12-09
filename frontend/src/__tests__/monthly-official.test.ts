/**
 * 当期正式月报下载 + 审核结论回写月报台账 的关键链路断言
 *
 * 场景：北溪 2026-11 有 v1（达标率91%，已审定）与 v2（达标率95%，候审中）两版修订。
 * 正式下载只能拿到最新一版审核通过的月报；候审、驳回的修订版不得混入；
 * 同一审核编号重复提交只生效一次；其他流域不受影响。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

import { saveRows, listRows, allRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import { createEntry, exportEntries, filterRows, runAction } from '@/api/local-service'
import type { EntryRow } from '@/data/types'

function resetAllData() {
  for (const [key, rows] of Object.entries(SEED_ROWS)) {
    saveRows(key, rows.map((r) => ({ ...r })))
  }
}

function makeAudit(values: Partial<EntryRow>): EntryRow {
  return {
    id: 900,
    status: '待确认',
    pending: true,
    abnormal: false,
    审核编号: 'AUDI-900',
    审核结论: '审核通过',
    审核日期: '2026-12-05',
    登记编号: 'AUDI-900',
    负责人: '审核组',
    生效版本: 'v1',
    附注: '',
    ...values,
  } as EntryRow
}

beforeEach(() => resetAllData())

// ============================================================
// 1. 当期正式月报选择：候审期间只能拿到已审定的 v1
// ============================================================
describe('officialMonthlyReport 当期正式版选择', () => {
  it('v2 候审期间，当期正式版仍是已审定的 v1（91%），95% 不得混入', async () => {
    const { officialMonthlyReport } = await import('@/domain/monthly')
    const result = officialMonthlyReport('北溪', '2026-11')
    expect(result.deliverable).toBe(true)
    expect(String(result.row?.['登记编号'])).toBe('MONT-0004')
    expect(String(result.row?.['达标率'])).toBe('91%')
    expect(result.auditNo).toBe('AUDI-0004')
    expect(result.conclusion).toBe('审核通过')
    // 审核依据与候审提示都要能看到
    expect(result.summary).toContain('AUDI-0004')
    expect(result.summary).toContain('候审')
    // 修订记录里能看到 v2 正在候审
    const v2 = result.revisions.find((rev) => rev.version === 'v2')
    expect(v2?.state).toBe('候审中')
  })

  it('正式月报 CSV 只有一行数据，带报告编号与审核结论', async () => {
    const { officialMonthlyReport, buildOfficialMonthlyCsv } = await import('@/domain/monthly')
    const result = officialMonthlyReport('北溪', '2026-11')
    const { filename, content } = buildOfficialMonthlyCsv(result)
    expect(filename).toContain('北溪')
    expect(filename).toContain('2026-11')
    const lines = content.replace(/^﻿/, '').split('\n')
    expect(lines).toHaveLength(2)
    expect(lines[0]).toContain('审核编号')
    expect(lines[0]).toContain('审核结论')
    expect(lines[1]).toContain('MONT-0004')
    expect(lines[1]).toContain('91%')
    expect(lines[1]).toContain('AUDI-0004')
    expect(lines[1]).toContain('审核通过')
    // 候审中的 v2 不得写入正式 CSV
    expect(content).not.toContain('MONT-0005')
    expect(content).not.toContain('95%')
  })

  it('未登记的流域月份给出具体原因', async () => {
    const { officialMonthlyReport } = await import('@/domain/monthly')
    const result = officialMonthlyReport('北溪', '2026-10')
    expect(result.deliverable).toBe(false)
    expect(result.reason).toContain('暂不可交付')
    expect(result.reason).toContain('尚未登记')
  })

  it('只有候审版本时说明正在候审', async () => {
    const { officialMonthlyReport } = await import('@/domain/monthly')
    saveRows('monthly', [
      ...listRows('monthly'),
      {
        id: 50,
        status: '已确认',
        pending: false,
        abnormal: false,
        统计月份: '2026-12',
        流域名称: '南江',
        达标率: '88%',
        登记编号: 'MONT-0050',
        负责人: '统计员',
        生效版本: 'v1',
        附注: '',
      },
    ])
    const result = officialMonthlyReport('南江', '2026-12')
    expect(result.deliverable).toBe(false)
    expect(result.reason).toContain('候审')
  })

  it('修订版还在编制中（未送审）时说明未送审', async () => {
    const { officialMonthlyReport } = await import('@/domain/monthly')
    saveRows('monthly', [
      ...listRows('monthly'),
      {
        id: 51,
        status: '草稿',
        pending: true,
        abnormal: false,
        统计月份: '2026-12',
        流域名称: '西河',
        达标率: '76%',
        登记编号: 'MONT-0051',
        负责人: '统计员',
        生效版本: 'v1',
        附注: '',
      },
    ])
    const result = officialMonthlyReport('西河', '2026-12')
    expect(result.deliverable).toBe(false)
    expect(result.reason).toContain('未送审')
  })
})

// ============================================================
// 2. 审核结论回写月报台账
// ============================================================
describe('writeBackAuditConclusionToMonthly 审核结论回写', () => {
  it('v2 审核通过后回写台账，当期正式版变为 v2，且只有一份', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const { officialMonthlyReport, buildOfficialMonthlyCsv } = await import('@/domain/monthly')

    const audit = makeAudit({
      审核编号: 'AUDI-0006',
      审核结论: '审核通过',
      附注: '关联监测月报 MONT-0005（2026-11 北溪 v2）',
    })
    const result = writeBackAuditConclusionToMonthly(audit)
    expect(result.applied).toBe(true)
    expect(result.monthlyIds).toEqual([5])

    const monthly = listRows('monthly').find((row) => Number(row.id) === 5)
    expect(String(monthly?.['审核编号'])).toBe('AUDI-0006')
    expect(String(monthly?.['审核结论'])).toBe('审核通过')

    // 当期正式版换成 v2，CSV 里只有 v2 一行，不能同时混入两份
    const official = officialMonthlyReport('北溪', '2026-11')
    expect(official.deliverable).toBe(true)
    expect(String(official.row?.['登记编号'])).toBe('MONT-0005')
    const { content } = buildOfficialMonthlyCsv(official)
    expect(content).toContain('MONT-0005')
    expect(content).toContain('95%')
    expect(content).toContain('AUDI-0006')
    expect(content).not.toContain('MONT-0004')
    expect(content).not.toContain('91%')
    expect(content.replace(/^﻿/, '').split('\n')).toHaveLength(2)
  })

  it('重复提交同一个审核编号只生效一次', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const first = makeAudit({ 审核编号: 'AUDI-0006', 审核结论: '审核通过', 附注: '关联监测月报 MONT-0005' })
    expect(writeBackAuditConclusionToMonthly(first).applied).toBe(true)

    // 同一个审核编号再次提交（即使结论不同）不再生效
    const duplicate = makeAudit({ 审核编号: 'AUDI-0006', 审核结论: '不通过', 附注: '关联监测月报 MONT-0005' })
    const second = writeBackAuditConclusionToMonthly(duplicate)
    expect(second.applied).toBe(false)
    expect(second.message).toContain('重复')

    const monthly = listRows('monthly').find((row) => Number(row.id) === 5)
    expect(String(monthly?.['审核结论'])).toBe('审核通过')
  })

  it('v2 被驳回后，当期正式版仍是 v1', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const { officialMonthlyReport } = await import('@/domain/monthly')

    const audit = makeAudit({ 审核编号: 'AUDI-0007', 审核结论: '驳回-数据存疑', 附注: '关联监测月报 MONT-0005' })
    expect(writeBackAuditConclusionToMonthly(audit).applied).toBe(true)

    const official = officialMonthlyReport('北溪', '2026-11')
    expect(official.deliverable).toBe(true)
    expect(String(official.row?.['登记编号'])).toBe('MONT-0004')
    const v2 = official.revisions.find((rev) => rev.version === 'v2')
    expect(v2?.state).toBe('未通过')
  })

  it('全部版本都未通过时暂不可交付并说明原因', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const { officialMonthlyReport } = await import('@/domain/monthly')

    writeBackAuditConclusionToMonthly(makeAudit({ 审核编号: 'AUDI-0008', 审核结论: '不通过', 附注: '关联监测月报 MONT-0004' }))
    writeBackAuditConclusionToMonthly(makeAudit({ 审核编号: 'AUDI-0009', 审核结论: '驳回', 附注: '关联监测月报 MONT-0005' }))

    const official = officialMonthlyReport('北溪', '2026-11')
    expect(official.deliverable).toBe(false)
    expect(official.reason).toContain('暂不可交付')
    expect(official.reason).toContain('审核未通过')
  })

  it('附注只写月份和流域时定位到待审的修订版，不覆盖已审定版本', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const audit = makeAudit({ 审核编号: 'AUDI-0010', 审核结论: '审核通过', 附注: '监测月报 2026-11 北溪 复核' })
    const result = writeBackAuditConclusionToMonthly(audit)
    expect(result.applied).toBe(true)
    expect(result.monthlyIds).toEqual([5])
    // 已审定的 v1 保持原审核编号不被覆盖
    const v1 = listRows('monthly').find((row) => Number(row.id) === 4)
    expect(String(v1?.['审核编号'])).toBe('AUDI-0004')
  })

  it('尚未出具结论（待审核）的审核不回写台账', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const audit = makeAudit({ 审核编号: 'AUDI-0005', 审核结论: '待审核', 附注: '关联监测月报 MONT-0005' })
    const result = writeBackAuditConclusionToMonthly(audit)
    expect(result.applied).toBe(false)
    const monthly = listRows('monthly').find((row) => Number(row.id) === 5)
    expect(String(monthly?.['审核编号'] || '')).toBe('')
  })

  it('其他流域的月报台账不跟着变化', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    const before = listRows('monthly').filter((row) => String(row['流域名称']) !== '北溪')
    writeBackAuditConclusionToMonthly(makeAudit({ 审核编号: 'AUDI-0011', 审核结论: '审核通过', 附注: '关联监测月报 MONT-0005' }))
    const after = listRows('monthly').filter((row) => String(row['流域名称']) !== '北溪')
    expect(after).toEqual(before)
  })
})

// ============================================================
// 3. 送审链路：提交月报生成审核任务，且同一版只送审一次
// ============================================================
describe('月报送审链路', () => {
  it('提交月报后生成带登记编号的审核任务，重复送审不重复生成', async () => {
    const { createAuditOnMonthlyConfirm } = await import('@/domain/monthly')
    const monthlyRow: EntryRow = {
      id: 60,
      status: '已确认',
      pending: false,
      abnormal: false,
      统计月份: '2026-12',
      流域名称: '南江',
      达标率: '88%',
      登记编号: 'MONT-0060',
      负责人: '统计员',
      生效版本: 'v1',
      附注: '',
    }
    const audit = createAuditOnMonthlyConfirm(monthlyRow)
    expect(audit).not.toBeNull()
    expect(String(audit?.['附注'])).toContain('MONT-0060')
    expect(String(audit?.['附注'])).toContain('2026-12')
    expect(String(audit?.['附注'])).toContain('南江')
    // 同一登记编号再次送审不重复生成
    expect(createAuditOnMonthlyConfirm(monthlyRow)).toBeNull()
  })

  it('local-service 的登记与动作流转按需加载领域规则后仍然可用', async () => {
    const bad = await createEntry('monthly', { 统计月份: '', 流域名称: '', 达标率: '' })
    expect(bad.ok).toBe(false)
    expect(bad.message).toContain('缺少必填字段')

    const created = await createEntry('monthly', {
      统计月份: '2026-12',
      流域名称: '东湖',
      达标率: '83%',
      登记编号: 'MONT-0061',
      负责人: '统计员',
      生效版本: 'v1',
      附注: '',
    })
    expect(created.ok).toBe(true)
    const row = listRows('monthly').find((r) => String(r['登记编号']) === 'MONT-0061')
    expect(row?.status).toBe('草稿')

    const acted = await runAction('monthly', Number(row?.id), '提交月报')
    expect(acted.ok).toBe(true)
    expect(listRows('monthly').find((r) => Number(r.id) === Number(row?.id))?.status).toBe('已确认')
  })
})

// ============================================================
// 4. 历史记录查询保留：通用导出与登记号回查不受影响
// ============================================================
describe('历史记录查询保留', () => {
  it('通用导出清单仍包含同一流域月份的全部修订版', () => {
    const { content } = exportEntries('monthly', { 流域名称: '北溪', 统计月份: '2026-11' })
    expect(content).toContain('MONT-0004')
    expect(content).toContain('MONT-0005')
    expect(content).toContain('91%')
    expect(content).toContain('95%')
  })

  it('v2 审定后，历史版 v1 仍可凭原登记号回查', async () => {
    const { writeBackAuditConclusionToMonthly } = await import('@/domain/audit')
    writeBackAuditConclusionToMonthly(makeAudit({ 审核编号: 'AUDI-0006', 审核结论: '审核通过', 附注: '关联监测月报 MONT-0005' }))

    const matched = filterRows(listRows('monthly'), { 登记编号: 'MONT-0004' })
    expect(matched).toHaveLength(1)
    expect(String(matched[0]['生效版本'])).toBe('v1')
    expect(String(matched[0]['审核结论'])).toBe('审核通过')
  })
})

// ============================================================
// 5. 工作台界面：处理月报、送审、正式下载端到端
// ============================================================
describe('监测月报工作台', () => {
  function stubDownload() {
    const captured: Blob[] = []
    // jsdom 没有实现 createObjectURL，这里补一个并截获下载内容
    URL.createObjectURL = (blob: Blob) => {
      captured.push(blob)
      return 'blob:mock'
    }
    URL.revokeObjectURL = () => {}
    HTMLAnchorElement.prototype.click = vi.fn()
    return captured
  }

  function blobText(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsText(blob)
    })
  }

  async function settle() {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 0))
    await flushPromises()
  }

  it('候审期间下载正式月报只含 v1，且页面说明审核依据', async () => {
    const captured = stubDownload()
    const { default: WorkbenchView } = await import('@/views/WorkbenchView.vue')
    const wrapper = mount(WorkbenchView, { props: { moduleKey: 'monthly' } })
    await settle()

    await wrapper.find('[data-testid="filter-统计月份"]').setValue('2026-11')
    await wrapper.find('[data-testid="filter-流域名称"]').setValue('北溪')
    await wrapper.find('form.filter-bar').trigger('submit')
    await settle()

    // 页面能看到当期可交付结果及审核依据
    const note = wrapper.find('[data-testid="official-note"]')
    expect(note.exists()).toBe(true)
    expect(note.text()).toContain('MONT-0004')
    expect(note.text()).toContain('AUDI-0004')

    // 下载正式月报：只有 v1 一行
    await wrapper.find('[data-testid="download-official"]').trigger('click')
    await settle()
    expect(captured).toHaveLength(1)
    const csv = await blobText(captured[0])
    expect(csv).toContain('MONT-0004')
    expect(csv).toContain('91%')
    expect(csv).not.toContain('MONT-0005')
    expect(csv).not.toContain('95%')
    wrapper.unmount()
  })

  it('登记月报 → 提交月报送审 → 候审期间正式下载给出暂不可交付原因', async () => {
    stubDownload()
    const { default: WorkbenchView } = await import('@/views/WorkbenchView.vue')
    const wrapper = mount(WorkbenchView, { props: { moduleKey: 'monthly' } })
    await settle()

    // 登记新流域月报
    await wrapper.find('[data-testid="open-create"]').trigger('click')
    await wrapper.find('[data-testid="create-统计月份"]').setValue('2026-12')
    await wrapper.find('[data-testid="create-流域名称"]').setValue('南江')
    await wrapper.find('[data-testid="create-达标率"]').setValue('88%')
    await wrapper.find('[data-testid="create-登记编号"]').setValue('MONT-0006')
    await wrapper.find('[data-testid="create-生效版本"]').setValue('v1')
    await wrapper.find('[data-testid="submit-create"]').trigger('submit')
    await settle()

    const created = listRows('monthly').find((row) => String(row['登记编号']) === 'MONT-0006')
    expect(created).toBeDefined()

    // 送审：提交月报后自动生成审核任务
    await wrapper.find(`[data-testid="action-${created?.id}-提交月报"]`).trigger('click')
    await settle()
    const audits = allRows()['audit']
    expect(audits.some((row) => String(row['附注']).includes('MONT-0006'))).toBe(true)

    // 候审期间下载正式月报：给出暂不可交付的具体原因
    await wrapper.find('[data-testid="filter-统计月份"]').setValue('2026-12')
    await wrapper.find('[data-testid="filter-流域名称"]').setValue('南江')
    await wrapper.find('form.filter-bar').trigger('submit')
    await settle()
    await wrapper.find('[data-testid="download-official"]').trigger('click')
    await settle()
    expect(wrapper.find('.error-text').exists()).toBe(true)
    expect(wrapper.find('.error-text').text()).toContain('暂不可交付')
    expect(wrapper.find('.error-text').text()).toContain('候审')
    wrapper.unmount()
  })

  it('非月报模块不显示正式月报下载入口', async () => {
    const { default: WorkbenchView } = await import('@/views/WorkbenchView.vue')
    const wrapper = mount(WorkbenchView, { props: { moduleKey: 'audit' } })
    await settle()
    expect(wrapper.find('[data-testid="download-official"]').exists()).toBe(false)
    wrapper.unmount()
  })
})
