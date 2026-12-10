import { inject, Injectable } from '@angular/core';
import { Ref } from '../model/ref';
import { Role } from '../model/user';
import { Store } from '../store/store';
import { capturesAny, expandedTagsInclude, hasTag, isOwner, isOwnerTag, localTag, privateTag, publicTag, qualifyTags } from '../util/tag';
import { ConfigService } from './config.service';

@Injectable({
  providedIn: 'root'
})
export class AuthzService {
  private store = inject(Store);
  private config = inject(ConfigService);


  writeAccess(ref: Ref): boolean {
    if (!this.store.account.signedIn()) return false;
    if (ref.origin !== this.store.account.origin()) return false;
    if (hasTag('locked', ref)) return false;
    if (this.store.account.mod) return true;
    if (isOwnerTag(this.store.account.tag(), ref)) return true;
    const access = this.store.account.access();
    if (!access) return false;
    if (isOwner(access, ref)) return true;
    return !!capturesAny(access.writeAccess, qualifyTags(ref.tags, ref.origin));
  }

  taggingAccess(ref: Ref): boolean {
    if (!this.store.account.signedIn()) return false;
    if (ref.origin !== this.store.account.origin()) return false;
    if (this.store.account.editor) return true;
    if (isOwnerTag(this.store.account.tag(), ref)) return true;
    const access = this.store.account.access();
    if (!access) return false;
    if (isOwner(access, ref)) return true;
    return !!capturesAny(access.writeAccess, qualifyTags(ref.tags, ref.origin));
  }

  deleteAccess(ref: Ref): boolean {
    if (!this.store.account.signedIn()) return false;
    if (this.store.account.mod) return true;
    if (ref.origin !== this.store.account.origin()) return false;
    return this.taggingAccess(ref);
  }

  queryReadAccess(query?: string): boolean {
    if (!query) return false;
    for (const part of query.split(/[-|:!()\s]+/)) {
      if (part && !this.tagReadAccess(part)) return false;
    }
    return true;
  }

  canAddTag(tag?: string): boolean {
    if (!tag) return false;
    tag = localTag(tag);
    if (!this.store.account.admin && sealed(tag, this.config.cursorSeals)) return false;
    if (!this.store.account.mod && sealed(tag, this.config.modSeals)) return false;
    if (!this.store.account.editor && sealed(tag, this.config.editorSeals)) return false;
    if (publicTag(tag)) return true;
    if (!this.store.account.signedIn()) return false;
    if (this.store.account.mod) return true;
    if (this.store.account.localTag() === tag) return true;
    const access = this.store.account.access();
    if (!access) return false;
    if (capturesAny(access.tagReadAccess, [tag])) return true;
    return !!capturesAny(access.readAccess, [tag]);
  }

  tagReadAccess(tag?: string): boolean {
    if (!tag) return false;
    if (tag.startsWith('!')) tag = tag.substring(1);
    tag = localTag(tag);
    if (!privateTag(tag)) return true;
    if (!this.store.account.signedIn()) return false;
    if (this.store.account.mod) return true;
    if (this.store.account.localTag() === tag) return true;
    const access = this.store.account.access();
    if (!access) return false;
    if (capturesAny(access.tagReadAccess, [tag])) return true;
    return !!capturesAny(access.readAccess, [tag]);
  }

  tagWriteAccess(tag?: string): boolean {
    if (!this.store.account.signedIn()) return false;
    if (!tag) return false;
    tag = localTag(tag);
    if (tag === 'locked') return false;
    if (this.store.account.mod) return true;
    if (this.store.account.editor && publicTag(tag)) return true;
    if (this.store.account.localTag() === tag) return true;
    const access = this.store.account.access();
    if (!access) return false;
    if (capturesAny(access.tagWriteAccess, [tag])) return true;
    return !!capturesAny(access.writeAccess, [tag]);
  }

  hasRole(role: Role) {
    switch(role) {
      case 'ROLE_ADMIN': return this.store.account.admin;
      case 'ROLE_MOD': return this.store.account.mod;
      case 'ROLE_EDITOR': return this.store.account.editor;
      case 'ROLE_USER': return this.store.account.user;
      case 'ROLE_VIEWER': return this.store.account.viewer;
      case 'ROLE_ANONYMOUS': return true;
      case 'ROLE_BANNED': return this.store.account.banned;
    }
  }
}

/**
 * The server strips seals and their child tags, e.g. `_seal/user/bob` is a `_seal`.
 */
function sealed(tag: string, seals: string[]) {
  return seals.some(s => expandedTagsInclude(tag, s));
}
