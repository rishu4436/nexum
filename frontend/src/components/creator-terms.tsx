export function CreatorTerms({address,unit,remove,disabled}:{address:string;unit:string;remove?:()=>void;disabled?:boolean}) {
  return <div className="soft-panel stack tight">
    <strong>Creator Magic Link</strong>
    <code className="break">{address}</code>
    <small>This creator earns 50% of the existing 0.1% NEXUM fee on verified direct swaps at settlement.
      No extra platform fee applies. External swaps and self-referrals are excluded.</small>
    <small>Fees settle from 2 {unit} per payer and creator pair. NEXUM keeps any odd lovelace.</small>
    {remove&&<button type="button" className="button secondary" disabled={disabled} onClick={remove}>Remove creator</button>}
  </div>;
}
