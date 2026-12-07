/** O tucano do Ajuri aparece ao lado do nome da marca. */
export function BrandMark({className=''}:{className?:string}) {
  return <img className={`ajuri-mark ${className}`} src="/brand/ajuri-mark.svg" alt="" aria-hidden="true" width="40" height="40" />
}
export function BrandSignature({className='',tagline=false}:{className?:string;tagline?:boolean}) {
  return <span className={`ajuri-signature ${className}`}><BrandMark /><span>{tagline?'Ajuri. Gente que faz junto.':'ajuri'}</span></span>
}
