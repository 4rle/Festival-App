import { read, utils, writeFileXLSX } from 'xlsx';
export function readSheets(data) {
  const book=read(data,{type:'array',cellFormula:false,cellHTML:false,sheetRows:1002});
  return book.SheetNames.map(name=>({name,rows:utils.sheet_to_json(book.Sheets[name],{header:1,raw:false,defval:''})}));
}
export function downloadTemplate(headers, example) {
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet([headers,example]),'マップピン');
  writeFileXLSX(book,'map-pins-template.xlsx');
}
