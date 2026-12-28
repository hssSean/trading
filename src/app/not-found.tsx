import { Btn } from '@/components/paper/ui';

export default function NotFound() {
  return (
    <div className="py-10">
      <p className="text-fs-h1 font-black leading-[1.2]">找不到這一頁</p>
      <p className="text-fs-body text-text-s mt-3 leading-[1.7]">網址可能打錯了，或這一頁已經搬家。舊的網址都還能用：資金頁併入總覽，策略頁在「策略」。</p>
      <div className="mt-6"><Btn href="/">回到總覽</Btn></div>
    </div>
  );
}
