// One versioned, atomic workspace per Firebase UID. No writes to the live team database.
export function emptyWorkspace() {
  return { version: 1, revision: 0, vehicles: [], tracks: [], logs: [], activeVehicle: null, activeTrack: null };
}
export async function openWorkspace(uid) {
  if (!uid) throw new Error('팀 인증이 필요합니다.');
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('just-jvds', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('workspaces');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error('브라우저 차량 해석 저장소를 열 수 없습니다.'));
    req.onblocked = () => reject(new Error('다른 JVDS 탭을 닫은 뒤 새로고침하세요.'));
  });
  return {
    read() {
      return new Promise((resolve, reject) => {
        const req = db.transaction('workspaces').objectStore('workspaces').get(uid);
        req.onsuccess = () => resolve(req.result ?? emptyWorkspace());
        req.onerror = () => reject(new Error('저장한 차량 해석 데이터를 불러오지 못했습니다.'));
      });
    },
    save(workspace) {
      return new Promise((resolve, reject) => {
        const tx = db.transaction('workspaces', 'readwrite');
        const store = tx.objectStore('workspaces');
        const req = store.get(uid);
        const next = { ...workspace, revision: workspace.revision + 1 };
        let conflict = false;
        req.onsuccess = () => {
          if ((req.result?.revision ?? 0) !== workspace.revision) {
            conflict = true;
            tx.abort();
          } else store.put(next, uid);
        };
        tx.oncomplete = () => resolve(next);
        tx.onabort = () => reject(new Error(conflict
          ? '다른 탭에서 저장했습니다. 현재 입력을 별도로 보관한 뒤 새로고침하세요.'
          : '저장에 실패했습니다. 브라우저 저장 공간과 권한을 확인하세요.'));
      });
    },
    close: () => db.close(),
  };
}
