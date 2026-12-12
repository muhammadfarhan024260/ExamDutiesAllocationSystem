import type { NavigatorScreenParams } from '@react-navigation/native';

export type StaffStackParams = {
  StaffList: undefined;
  StaffDetail: { id: number };
  StaffForm: { id?: number };
  GapForm: { staffId: number };
};

export type SessionStackParams = {
  SessionList: undefined;
  SessionForm: { id?: number };
  RoomList: undefined;
  RoomForm: { id?: number };
};

export type AllocationStackParams = {
  AllocationRosterPicker: undefined;
  AllocationHome: { rosterId: number };
  GenerateCompare: { rosterId: number };
  WhatIf: { rosterId: number };
  Replacement: { rosterId: number };
};

export type MoreStackParams = {
  MoreHome: undefined;
  DutyAllocation: NavigatorScreenParams<AllocationStackParams>;
};
