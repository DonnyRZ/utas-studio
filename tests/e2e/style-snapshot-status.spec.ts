import { expect, test } from '@playwright/test';
import type { Example, LibraryDetail, StyleLibrary } from '../../src/domain/types';
import { blueprint, studioState } from './mobile-support';

const saved:Example[]=[{id:1,revision:1,text:'Katanya cuma cek stok.'},
  {id:2,revision:1,text:'Rapat selesai sebelum tugas dibagi.'}];

for(const viewport of [{width:393,height:851},{width:1440,height:900}])test.describe(`status sumber gaya ${viewport.width}`,()=>{
  test.use({viewport});
  for(const scenario of ['added','edited','unchanged'] as const)test(`membedakan versi tersimpan dan pustaka ${scenario}`,async({page})=>{
    const current=scenario==='added'?[...saved,{id:3,revision:1,text:'Contoh baru yang belum dianalisis.'}]:
      scenario==='edited'?[{...saved[0],revision:2,text:'Contoh pertama sudah diubah.'},saved[1]]:[...saved].reverse();
    const library:StyleLibrary={id:7,name:'Gaya percakapan',exampleCount:current.length,versionId:31,ready:true};
    const detail:LibraryDetail={library,examples:current,active:{id:31,blueprint:{...blueprint,sources:saved}},analysis:null};
    await page.route('**/api/state',route=>route.fulfill({json:{...studioState(),libraries:[library]}}));
    await page.route('**/api/styles/7',route=>route.fulfill({json:detail}));
    await page.goto('/gaya');
    const card=page.getByRole('button',{name:/^Gaya percakapan/});
    await expect(card).toContainText(`${current.length} referensi di pustaka`);
    await expect(card).toContainText('Versi tersimpan siap dipakai');
    await card.click();
    await expect(page.getByText('Siap dipakai · 2 referensi tersimpan',{exact:true})).toBeVisible();
    const pending=page.getByText(/^Referensi berubah\./);
    if(scenario==='unchanged')await expect(pending).toHaveCount(0);
    else{
      await expect(pending).toBeVisible();
      await expect(pending).toContainText(`pustaka saat ini berisi ${current.length} referensi`);
      await expect(pending).toContainText('Pilih Perbarui Blueprint, tinjau, lalu simpan versi baru');
    }
    await expect(page.getByRole('link',{name:'Buat postingan dengan gaya ini'})).toHaveAttribute('href','/?style=7');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  });
});
