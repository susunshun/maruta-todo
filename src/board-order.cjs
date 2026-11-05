// Match the pointer against card midpoints, excluding the card being dragged.
function insertionBefore(cards,y,movingId){return cards.find(card=>card.id!==movingId&&y<card.top+card.height/2)?.id??null;}
module.exports={insertionBefore};
