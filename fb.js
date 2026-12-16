/* Firebase (SDK modulaire), chargé à la demande par app.js. Expose la même interface minimale que l'ancien SDK « compat ». */
import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import {getAuth,GoogleAuthProvider,signInWithPopup,onAuthStateChanged,signOut} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,collection,doc,setDoc,deleteDoc,onSnapshot,getDocs,writeBatch} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";

export function init(cfg){
  var app=initializeApp(cfg), auth=getAuth(app), db;
  try{ db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})}); }
  catch(e){ db=initializeFirestore(app,{}); }
  return {
    auth:{
      onAuthStateChanged:function(cb){ return onAuthStateChanged(auth,cb); },
      signIn:function(){ return signInWithPopup(auth,new GoogleAuthProvider()); },
      signOut:function(){ return signOut(auth); }
    },
    db:{
      collection:function(path){
        var c=collection(db,path);
        return {
          doc:function(id){ var d=doc(c,id); return {_ref:d, set:function(v){ return setDoc(d,v); }, delete:function(){ return deleteDoc(d); }}; },
          onSnapshot:function(opts,ok,err){ return onSnapshot(c,opts,ok,err); },
          get:function(){ return getDocs(c); }
        };
      },
      batch:function(){ var b=writeBatch(db); return {set:function(d,v){ b.set(d._ref,v); }, commit:function(){ return b.commit(); }}; }
    }
  };
}
