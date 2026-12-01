import { beforeEach, expect, it, vi } from 'vitest';
import type { Draft } from '../../src/domain/types';
const request=vi.hoisted(()=>vi.fn());
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/ai/openai',()=>({ask:request}));
import { gradeRelevance, relevanceFailure } from '../../src/server/ai/content-check';
const draft:Draft={slot:1,profile:'Kreatif bebas',angle:'Pesanan',device:'',text:'Pesanan “tanpa garam” datang saat panci ketiga mendidih.'};
beforeEach(()=>request.mockReset());
it('meminta bukti ulang ketika kutipan salah tanpa mengubah draf',async()=>{
  request.mockResolvedValueOnce({items:[{slot:1,relevant:true,evidence:'Pesanan tanpa garam datang',reason:'Pesanan dapur.'}]})
    .mockResolvedValueOnce({items:[{slot:1,relevant:true,evidence:'panci ketiga mendidih',reason:'Kegiatan memasak.'}]});
  const result=(await gradeRelevance('koki',[draft])).get(1);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][0]).toBe('repair_relevance_evidence');
  expect(relevanceFailure(draft.text,result,'koki')).toBe('');
});
it('tetap menolak isi tak relevan dan bukti yang dibuat sendiri',async()=>{
  request.mockResolvedValueOnce({items:[{slot:1,relevant:false,evidence:'',reason:'Label saja.'}]});
  expect(relevanceFailure(draft.text,(await gradeRelevance('koki',[draft])).get(1),'koki')).toBeTruthy();
  expect(request).toHaveBeenCalledTimes(1);
  request.mockReset().mockResolvedValue({items:[{slot:1,relevant:true,evidence:'bukti palsu',reason:'Tidak terbukti.'}]});
  expect(relevanceFailure(draft.text,(await gradeRelevance('koki',[draft])).get(1),'koki')).toMatch(/kutipan persis/);
});
it('hanya mengirim permintaan pengguna dan isi, tanpa rubrik atau nilai lama',async()=>{
  request.mockResolvedValue({items:[{slot:1,relevant:true,evidence:'panci ketiga mendidih',reason:'Kegiatan memasak.'}]});
  const contaminated={...draft,opening:'TEMPLATE',assessment:{style:{fits:true}},rules:['PAKSA_TEMPLATE']};
  await gradeRelevance('koki',[contaminated]);
  expect(request.mock.calls[0][2]).toEqual({userPrompt:'koki',drafts:[{slot:1,text:draft.text}]});
});
