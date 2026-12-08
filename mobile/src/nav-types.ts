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
